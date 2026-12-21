import { ref, computed, onUnmounted, nextTick, type ComputedRef } from "vue";
import { Room, RoomApi } from "@shared/entities";
import {
  Room as LiveKitRoom,
  RoomEvent,
  ConnectionState,
  RemoteParticipant,
  LocalParticipant,
  ParticipantEvent,
  ExternalE2EEKeyProvider,
  VideoPresets,
  VideoQuality,
  setLogLevel,
  LogLevel,
  type RoomOptions,
} from "livekit-client";
import e2eeWorkerUrl from "livekit-client/e2ee-worker?url";
import {
  normalizeLiveKitUrl,
  isValidToken,
  playNotificationSound,
  showToast,
  getAuthState,
  DEFAULT_PARTICIPANT_COLOR,
  getStoredDefaultVideoQuality,
  getStoredAudioInputDevice,
  getLiveKitAudioCaptureOptions,
  setRoomShortCode,
} from "@shared/lib";
import type { RoomTokenResponse } from "@shared/entities";

const PARTICIPANT_ID_STORAGE_KEY = "nonza:participant_id";

function getStoredParticipantId(shortCode: string): string | null {
  try {
    return localStorage.getItem(`${PARTICIPANT_ID_STORAGE_KEY}:${shortCode}`);
  } catch {
    return null;
  }
}

function setStoredParticipantId(shortCode: string, participantId: string): void {
  try {
    localStorage.setItem(
      `${PARTICIPANT_ID_STORAGE_KEY}:${shortCode}`,
      participantId,
    );
  } catch {}
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Убирает MaxListenersExceededWarning у PCTransport (livekit-client не вызывает setMaxListeners). */
function setLiveKitTransportMaxListeners(room: LiveKitRoom): void {
  const engine = (
    room as {
      engine?: {
        pcManager?: {
          publisher: { setMaxListeners: (n: number) => void };
          subscriber?: { setMaxListeners: (n: number) => void };
        };
      };
    }
  ).engine;
  const pm = engine?.pcManager;
  if (!pm) return;
  pm.publisher.setMaxListeners(100);
  pm.subscriber?.setMaxListeners(100);
}

export interface RoomConnectionState {
  room: Room | null;
  livekitRoom: LiveKitRoom | null;
  isConnecting: boolean;
  isConnected: boolean;
  isReconnecting: boolean;
  error: string | null;
  participants: Map<string, RemoteParticipant | LocalParticipant>;
  participantsVersion: number; // Version counter to force reactivity
  participantNames: Record<string, string>;
}

export interface UseRoomConnectionReturn {
  state: ComputedRef<RoomConnectionState>;
  localParticipant: ComputedRef<LocalParticipant | null>;
  remoteParticipants: ComputedRef<RemoteParticipant[]>;
  getDisplayName: (participant: RemoteParticipant | LocalParticipant) => string;
  connect: (
    shortCode: string,
    participantName: string,
    livekitUrl: string,
    options?: {
      iceTransportPolicy?: RTCConfiguration["iceTransportPolicy"];
      password?: string;
    },
    preferredIdentity?: string
  ) => Promise<void>;
  reconnect: () => Promise<void>;
  disconnect: () => void;
  updateParticipantMetadata: (payload: { color?: string | null }) => void;
  updateParticipantName: (name: string) => void;
}

export function useRoomConnection(roomApi: RoomApi): UseRoomConnectionReturn {
  const state = ref<RoomConnectionState>({
    room: null,
    livekitRoom: null,
    isConnecting: false,
    isConnected: false,
    isReconnecting: false,
    error: null,
    participants: new Map(),
    participantsVersion: 0,
    participantNames: {},
  });

  const lastShortCode = ref<string>("");
  const lastParticipantName = ref<string>("");
  const lastLivekitUrl = ref<string>("");
  const lastConnectOptions = ref<
    | {
        iceTransportPolicy?: RTCConfiguration["iceTransportPolicy"];
        password?: string;
      }
    | undefined
  >(undefined);
  const connectAbortedRef = ref(false);

  const updateParticipants = (
    updater: (map: Map<string, RemoteParticipant | LocalParticipant>) => void
  ) => {
    const next = new Map(state.value.participants) as Map<
      string,
      RemoteParticipant | LocalParticipant
    >;
    updater(next);
    state.value.participants = next;
    state.value.participantsVersion++;
  };

  const localParticipant = computed(() => {
    return state.value.livekitRoom?.localParticipant || null;
  }) as ComputedRef<LocalParticipant | null>;

  const remoteParticipants = computed(() => {
    const version = state.value.participantsVersion;
    const participants = state.value.participants;
    const local = state.value.livekitRoom?.localParticipant;
    const result = Array.from(participants.values()).filter(
      (p) => p !== local
    ) as RemoteParticipant[];
    void version;
    return result;
  }) as ComputedRef<RemoteParticipant[]>;

  /** Display name for UI: uses reactive participantNames so other clients see name updates */
  const getDisplayName = (
    participant: RemoteParticipant | LocalParticipant
  ): string => {
    const fromMap = state.value.participantNames[participant.identity];
    if (fromMap !== undefined && fromMap !== "") return fromMap;
    return participant.name ?? participant.identity;
  };

  const connect = async (
    shortCode: string,
    participantName: string,
    livekitUrl: string,
    options?: {
      iceTransportPolicy?: RTCConfiguration["iceTransportPolicy"];
      password?: string;
    },
    preferredIdentity?: string
  ): Promise<void> => {
    if (state.value.isConnecting || state.value.isConnected) {
      throw new Error("Already connecting or connected");
    }

    state.value = { ...state.value, isConnecting: true, error: null };
    connectAbortedRef.value = false;

    try {
      // Get room info
      const room = await roomApi.getByShortCode(shortCode);
      state.value = { ...state.value, room };
      setRoomShortCode(room?.short_code ?? shortCode);
      console.log("[room] room loaded", shortCode, room?.room_type);

      // Get token
      const storedParticipantId = getStoredParticipantId(shortCode);
      const isCreatorInConferenceHall =
        room?.room_type === "conference_hall" &&
        room?.created_by_user_id &&
        getAuthState()?.user?.id === room.created_by_user_id;
      const participantIdentity =
        isCreatorInConferenceHall && room?.conference_hall_leader_id
          ? room.conference_hall_leader_id
          : preferredIdentity ?? storedParticipantId ?? undefined;
      const tokenResponse: RoomTokenResponse = await roomApi.getToken(
        shortCode,
        {
          participant_name: participantName,
          participant_identity: participantIdentity,
          password: options?.password,
        }
      );

      if (tokenResponse.participant_id) {
        setStoredParticipantId(shortCode, tokenResponse.participant_id);
      }

      // Validate token
      if (!isValidToken(tokenResponse.token)) {
        throw new Error("Invalid token received from server");
      }

      // Normalize LiveKit URL
      const connectUrl = normalizeLiveKitUrl(tokenResponse.url || livekitUrl);

      const useE2EE = Boolean(tokenResponse.encryption_key?.trim());
      const quality = getStoredDefaultVideoQuality();
      const captureResolution =
        quality === "1080p"
          ? VideoPresets.h1080.resolution
          : quality === "720p"
            ? VideoPresets.h720.resolution
            : VideoPresets.h360.resolution;
      const videoEncoding =
        quality === "1080p"
          ? { ...VideoPresets.h1080.encoding, maxBitrate: 4_500_000 }
          : quality === "720p"
            ? VideoPresets.h720.encoding
            : VideoPresets.h360.encoding;
      const simulcastLayers =
        quality === "1080p"
          ? [VideoPresets.h720, VideoPresets.h360]
          : quality === "720p"
            ? [VideoPresets.h360]
            : [];
      const roomOptions: RoomOptions = {
        adaptiveStream: false,
        dynacast: true,
        audioCaptureDefaults: getLiveKitAudioCaptureOptions(
          getStoredAudioInputDevice(),
        ),
        videoCaptureDefaults: { resolution: captureResolution },
        publishDefaults: {
          simulcast: simulcastLayers.length > 0,
          videoEncoding,
          videoSimulcastLayers: simulcastLayers,
          screenShareEncoding: videoEncoding,
          screenShareSimulcastLayers: simulcastLayers,
        },
      };
      let keyProvider: InstanceType<typeof ExternalE2EEKeyProvider> | null =
        null;

      if (useE2EE) {
        keyProvider = new ExternalE2EEKeyProvider();
        const worker = new Worker(e2eeWorkerUrl, { type: "module" });
        roomOptions.encryption = { keyProvider, worker };
      }

      const livekitRoom = new LiveKitRoom(roomOptions);

      if (keyProvider && tokenResponse.encryption_key) {
        const keyBuffer = base64ToArrayBuffer(tokenResponse.encryption_key);
        await keyProvider.setKey(keyBuffer);
        await livekitRoom.setE2EEEnabled(true);
      }

      const iceServers = tokenResponse.ice_servers?.length
        ? tokenResponse.ice_servers.map((s) => {
            const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
            const username =
              s.username ?? (s as { Username?: string }).Username;
            const credential =
              s.credential ?? (s as { Credential?: string }).Credential;
            return {
              urls,
              ...(username && credential && { username, credential }),
            };
          })
        : undefined;
      const rtcConfig: RTCConfiguration = {
        ...(iceServers && { iceServers }),
        ...(options?.iceTransportPolicy && {
          iceTransportPolicy: options.iceTransportPolicy,
        }),
      };
      try {
        await livekitRoom.connect(connectUrl, tokenResponse.token, {
          rtcConfig,
        });
      } catch (connectError) {
        console.error("LiveKit connection error:", connectError);
        const errorMessage =
          connectError instanceof Error
            ? connectError.message
            : "Unknown error";
        throw new Error(
          `Failed to connect to LiveKit: ${errorMessage}. ` +
            `Please check: 1) LiveKit server is running at ${connectUrl}, ` +
            `2) Token is valid, 3) Network connectivity`
        );
      }

      if (connectAbortedRef.value) {
        setLogLevel(LogLevel.silent);
        try {
          await livekitRoom.disconnect();
        } catch {
          /* ignore */
        } finally {
          setLogLevel(LogLevel.warn);
        }
        return;
      }

      state.value = {
        ...state.value,
        livekitRoom,
        isConnected: true,
        isReconnecting: false,
      };
      lastShortCode.value = shortCode;
      lastParticipantName.value = participantName;
      lastLivekitUrl.value = livekitUrl;
      lastConnectOptions.value = options;

      setupEventListeners(livekitRoom);
      setLiveKitTransportMaxListeners(livekitRoom);

      if (livekitRoom.localParticipant) {
        const local = livekitRoom.localParticipant;
        const nextNames = { ...state.value.participantNames };
        if (local.name) nextNames[local.identity] = local.name;
        const nextMap = new Map(state.value.participants);
        nextMap.set(local.identity, local);
        state.value = {
          ...state.value,
          participantNames: nextNames,
          participants: nextMap,
          participantsVersion: state.value.participantsVersion + 1,
        };
        const room = state.value.room;
        const orgColor =
          room?.current_user_org_color?.trim() || null;
        const authUser = getAuthState()?.user;
        const profileColor =
          authUser?.color && authUser.color.trim() !== ""
            ? authUser.color
            : null;
        const participantColor =
          orgColor ?? profileColor ?? DEFAULT_PARTICIPANT_COLOR;
        try {
          local.setMetadata(JSON.stringify({ color: participantColor }));
        } catch {
          // ignore if token does not allow metadata update
        }
      }

      playNotificationSound("local_joined").catch(() => {});
    } catch (error) {
      state.value = {
        ...state.value,
        error:
          error instanceof Error ? error.message : "Failed to connect",
      };
      throw error;
    } finally {
      connectAbortedRef.value = false;
      state.value = { ...state.value, isConnecting: false };
    }
  };

  const disconnect = async (): Promise<void> => {
    if (state.value.isConnecting) {
      connectAbortedRef.value = true;
    }
    if (state.value.isConnected && state.value.livekitRoom) {
      playNotificationSound("participant_left").catch(() => {});
    }
    if (state.value.livekitRoom) {
      const room = state.value.livekitRoom;
      const muteSignalLeaveNoise =
        room.state !== ConnectionState.Connected;
      if (muteSignalLeaveNoise) {
        setLogLevel(LogLevel.silent);
      }
      try {
        await room.disconnect();
      } catch {
        /* ignore */
      } finally {
        if (muteSignalLeaveNoise) {
          setLogLevel(LogLevel.warn);
        }
      }
    }
    state.value = {
      ...state.value,
      room: null,
      livekitRoom: null,
      isConnected: false,
      isReconnecting: false,
      participants: new Map(),
      participantNames: {},
    };
    lastShortCode.value = "";
    lastParticipantName.value = "";
    lastLivekitUrl.value = "";
  };

  const reconnect = async (): Promise<void> => {
    const code = lastShortCode.value?.trim();
    const name = lastParticipantName.value?.trim();
    const url = lastLivekitUrl.value;
    if (!code || !name || !url) {
      state.value.isReconnecting = false;
      state.value.error = "Нет данных для переподключения";
      return;
    }
    state.value.error = null;
    try {
      await connect(code, name, url, lastConnectOptions.value);
    } catch (err) {
      state.value.error =
        err instanceof Error ? err.message : "Не удалось переподключиться";
    }
  };

  const setupEventListeners = (room: LiveKitRoom) => {
    // Subscribe to tracks of already connected participants
    const initialParticipants = new Map<
      string,
      RemoteParticipant | LocalParticipant
    >();
    const setRemoteVideoQualityHigh = (pub: { kind?: string; setVideoQuality?: (q: VideoQuality) => void }) => {
      if (pub.kind === "video" && typeof pub.setVideoQuality === "function") {
        pub.setVideoQuality(VideoQuality.HIGH);
      }
    };
    room.remoteParticipants.forEach((participant) => {
      initialParticipants.set(participant.identity, participant);
      participant.trackPublications.forEach((publication) => {
        if (publication.trackSid && !publication.isSubscribed) {
          publication.setSubscribed(true);
          setRemoteVideoQualityHigh(publication);
        }
      });
    });
    // Add local participant if exists
    if (room.localParticipant) {
      initialParticipants.set(
        room.localParticipant.identity,
        room.localParticipant
      );
    }
    state.value.participants = initialParticipants;
    state.value.participantsVersion++;
    initialParticipants.forEach((p) => {
      if (p.name) state.value.participantNames[p.identity] = p.name;
    });

    const setupParticipantListeners = (
      participant: RemoteParticipant | LocalParticipant
    ) => {
      participant.on(ParticipantEvent.ParticipantMetadataChanged, () => {
        nextTick(() => {
          if (participant.name !== undefined)
            state.value.participantNames[participant.identity] =
              participant.name;
          updateParticipants((map) => {
            map.set(participant.identity, participant);
          });
        });
      });

      participant.on(
        ParticipantEvent.ParticipantNameChanged,
        (name: string) => {
          nextTick(() => {
            state.value.participantNames[participant.identity] = name;
            updateParticipants((map) => {
              map.set(participant.identity, participant);
            });
          });
        }
      );
    };

    // Setup listeners for already connected participants
    room.remoteParticipants.forEach((participant) => {
      setupParticipantListeners(participant);
    });

    // Setup listeners for local participant
    if (room.localParticipant) {
      setupParticipantListeners(room.localParticipant);
    }

    const setParticipantDisplayName = (
      participant: RemoteParticipant | LocalParticipant,
      name: string
    ) => {
      state.value.participantNames[participant.identity] = name;
    };

    const handleRoomMetadataChanged = (
      _metadata: string | undefined,
      participant: RemoteParticipant | LocalParticipant
    ) => {
      const newName = participant.name ?? "";
      setParticipantDisplayName(participant, newName);
      updateParticipants((map) => {
        map.delete(participant.identity);
        map.set(participant.identity, participant);
      });
    };

    const handleRoomNameChanged = (
      name: string,
      participant: RemoteParticipant | LocalParticipant
    ) => {
      nextTick(() => {
        setParticipantDisplayName(participant, name);
        updateParticipants((map) => {
          map.set(participant.identity, participant);
        });
      });
    };

    room.on(RoomEvent.ParticipantMetadataChanged, handleRoomMetadataChanged);
    room.on(RoomEvent.ParticipantNameChanged, handleRoomNameChanged);

    room.on(RoomEvent.ConnectionStateChanged, (s: ConnectionState) => {
      if (
        s === ConnectionState.Reconnecting ||
        s === ConnectionState.SignalReconnecting
      ) {
        state.value.isReconnecting = true;
      } else if (s === ConnectionState.Connected) {
        state.value.isReconnecting = false;
      } else if (s === ConnectionState.Disconnected) {
        try {
          room.disconnect();
        } catch {
          // room may already be disconnecting
        }
        state.value.isConnected = false;
        state.value.livekitRoom = null;
        state.value.isReconnecting = true;
        state.value.participants.clear();
        state.value.participantNames = {};
        state.value.participantsVersion++;
      }
    });

    room.on(
      RoomEvent.ParticipantConnected,
      (participant: RemoteParticipant) => {
        playNotificationSound("participant_joined").catch(() => {});
        const displayName = participant.name ?? participant.identity;
        showToast(`${displayName} зашёл в комнату`, { variant: "info" });
        setupParticipantListeners(participant);

        participant.trackPublications.forEach((publication) => {
          if (publication.trackSid && !publication.isSubscribed) {
            publication.setSubscribed(true);
            setRemoteVideoQualityHigh(publication);
          }
        });

        nextTick(() => {
          if (participant.name)
            state.value.participantNames[participant.identity] =
              participant.name;
          updateParticipants((map) => {
            map.set(participant.identity, participant);
          });
        });
      }
    );

    room.on(
      RoomEvent.ParticipantDisconnected,
      (participant: RemoteParticipant) => {
        playNotificationSound("participant_left").catch(() => {});
        const displayName =
          state.value.participantNames[participant.identity] ??
          participant.name ??
          participant.identity;
        showToast(`${displayName} вышел из комнаты`, { variant: "info" });
        nextTick(() => {
          delete state.value.participantNames[participant.identity];
          updateParticipants((map) => {
            map.delete(participant.identity);
          });
        });
      }
    );

    // Batch track publish/unpublish: один updateParticipants на nextTick вместо N при быстрых событиях.
    const pendingBump = new Map<string, RemoteParticipant | LocalParticipant>();
    let bumpScheduled = false;
    const flushBump = () => {
      bumpScheduled = false;
      if (pendingBump.size === 0) return;
      updateParticipants((m) => {
        pendingBump.forEach((p, id) => m.set(id, p));
      });
      pendingBump.clear();
    };
    const bumpParticipant = (
      participant: RemoteParticipant | LocalParticipant
    ) => {
      pendingBump.set(participant.identity, participant);
      if (!bumpScheduled) {
        bumpScheduled = true;
        nextTick(flushBump);
      }
    };

    room.on(RoomEvent.TrackPublished, (publication, participant) => {
      if (
        participant instanceof RemoteParticipant &&
        publication.trackSid &&
        !publication.isSubscribed
      ) {
        publication.setSubscribed(true);
        setRemoteVideoQualityHigh(publication);
      }
      bumpParticipant(participant);
    });
    room.on(RoomEvent.TrackUnpublished, (_pub, participant) =>
      bumpParticipant(participant)
    );
    room.on(RoomEvent.LocalTrackPublished, (_pub, participant) =>
      bumpParticipant(participant)
    );
    room.on(RoomEvent.LocalTrackUnpublished, (_pub, participant) =>
      bumpParticipant(participant)
    );
  };

  onUnmounted(() => {
    disconnect();
  });

  const updateParticipantMetadata = (payload: { color?: string | null }) => {
    const local = state.value.livekitRoom?.localParticipant;
    if (!local) return;
    const color = payload.color ?? DEFAULT_PARTICIPANT_COLOR;
    try {
      local.setMetadata(JSON.stringify({ color }));
    } catch {
      // ignore if token does not allow metadata update
    }
  };

  const updateParticipantName = (name: string) => {
    const local = state.value.livekitRoom?.localParticipant;
    if (!local) return;
    try {
      local.setName(name.trim());
      state.value.participantNames[local.identity] = name.trim();
      state.value.participantsVersion++;
    } catch {
      // ignore if token does not allow metadata update
    }
  };

  const stateComputed = computed(
    () => state.value
  ) as unknown as ComputedRef<RoomConnectionState>;

  return {
    state: stateComputed,
    localParticipant,
    remoteParticipants,
    getDisplayName,
    connect,
    reconnect,
    disconnect,
    updateParticipantMetadata,
    updateParticipantName,
  };
}
