<template>
  <div class="dashboard bg-dark round-table-room">
    <header
      v-if="settingsInUpperMenu"
      class="round-table__top-menu room-header bg-dark-20"
    >
      <div class="room-info color-white font-bebas">
        <h2 class="room-info-title">{{ room?.name ?? "Созвон" }}</h2>
      </div>
      <div class="room-indicators">
        <Indicator
          v-if="
            !previewMode &&
            connectionIndicatorVisible &&
            connectionStatus !== 'good'
          "
          :trigger="false"
          :variant="connectionVariant"
          :title="connectionLabel"
          :aria-label="connectionLabel"
          role="status"
        >
          <PixelIcon :name="connectionIconName" variant="small" />
        </Indicator>
        <Button
          variant="default"
          size="small"
          title="Настройки"
          @click="handleSettings"
        >
          <PixelIcon name="settings" variant="small" />
        </Button>
      </div>
    </header>
    <div class="round-table-content">
      <div class="call-grid">
        <VideoParticipant
          v-for="p in roundTableParticipants"
          :key="`${participantsKey}-${p.identity}-${
            props.getDisplayName?.(p) ?? p.name ?? p.identity
          }`"
          :participant="p"
          :participant-name="
            isLocal(p)
              ? props.participantName
              : (props.getDisplayName?.(p) ?? p.name ?? p.identity)
          "
          :participant-color="participantColorFor(p)"
          :is-speaking="speakingIdentitySet.has(p.identity)"
          :show-full-size="roundTableParticipants.length > 1"
          :replica-text="replicaByParticipant[p.identity]?.text"
          @full-size="() => handleFullSize(p.identity)"
        />
        <template v-if="previewMode && roundTableParticipants.length === 0">
          <VideoParticipant
            :participant="null"
            participant-name="Alice"
            :is-speaking="false"
            :preview-mode="true"
          />
          <VideoParticipant
            :participant="null"
            participant-name="Bob"
            :is-speaking="false"
            :preview-mode="true"
          />
          <VideoParticipant
            :participant="null"
            participant-name="Charlie"
            :is-speaking="false"
            :preview-mode="true"
          />
        </template>
      </div>

      <div
        v-if="
          (collaborationEnabled &&
            (isDocumentOpen || (isWhiteboardOpen && !whiteboardFullscreen))) ||
          isTableChatOpen ||
          isTableDiceOpen ||
          (isSoundBarOpen && soundBarAvailable)
        "
        class="round-table-collab"
        aria-label="Совместная работа"
      >
        <div
          v-if="collaborationEnabled && isDocumentOpen"
          class="round-table-document"
          aria-label="Совместный документ"
        >
          <CollaborativeDocument
            :room="props.room"
            :participant-name="props.participantName"
            :participant-color="participantColorForDocument"
          />
        </div>
        <div
          v-if="
            collaborationEnabled && isWhiteboardOpen && !whiteboardFullscreen
          "
          class="round-table-whiteboard"
          aria-label="Совместная доска"
        >
          <CollaborativeWhiteboardShell
            :participant-color="participantColorForDocument"
            :room-id="props.room?.id ?? null"
          />
        </div>
        <div
          v-if="isTableChatOpen"
          class="round-table-table-chat"
          aria-label="Чат"
        >
          <MeetCollabPanel title="Чат">
            <TableCirclePublicChat
              :local-participant="localParticipant"
              :remote-participants="remoteParticipants"
              :participant-name="props.participantName"
              :get-display-name="props.getDisplayName"
              :livekit-room="props.livekitRoom"
              :room-id="props.room?.id"
              :room-short-code="props.room?.short_code"
            />
          </MeetCollabPanel>
        </div>
        <div
          v-if="isTableDiceOpen"
          class="round-table-table-dice"
          aria-label="Кости"
        >
          <MeetCollabPanel title="Кости">
            <TableCirclePublicTable
              :local-participant="localParticipant"
              :remote-participants="remoteParticipants"
              :participant-name="props.participantName"
              :get-display-name="props.getDisplayName"
              :livekit-room="props.livekitRoom"
            />
          </MeetCollabPanel>
        </div>
        <div
          v-show="isSoundBarOpen && soundBarAvailable"
          class="round-table-soundbar"
          aria-label="Звуки организации"
        >
          <MeetCollabPanel title="Саунд бар">
            <SoundBar
              layout="panel"
              :org-id="props.room?.organization_id ?? null"
              :livekit-room="props.livekitRoom"
              :preview-mode="previewMode"
            />
          </MeetCollabPanel>
        </div>
      </div>
    </div>

    <CallMenu
      display-room-type="round_table"
      :room-id="props.room?.id ?? null"
      :enabled-widget-ids="enabledRoundTableCallWidgets"
      :active-call-widget-ids="activeCallWidgetIds"
      @disconnect="handleDisconnect"
      @activate-call-widget="activateCallWidgetFromMenu"
    >
      <template #left>
        <Button
          :class="{
            active: mediaState.isAudioEnabled,
            default: !mediaState.isAudioEnabled,
          }"
          :title="
            mediaState.isAudioEnabled
              ? 'Выключить микрофон'
              : 'Включить микрофон'
          "
          @click="toggleAudio"
        >
          <PixelIcon
            :name="mediaState.isAudioEnabled ? 'mic-on' : 'mic-off'"
            variant="large"
          />
        </Button>
        <Button
          :class="{
            active: mediaState.isVideoEnabled,
            default: !mediaState.isVideoEnabled,
          }"
          :title="
            mediaState.isVideoEnabled ? 'Выключить видео' : 'Включить видео'
          "
          @click="toggleVideo"
        >
          <PixelIcon
            :name="mediaState.isVideoEnabled ? 'video-on' : 'video-off'"
            variant="large"
          />
        </Button>
        <Button
          v-if="!previewMode"
          :class="{
            active: mediaState.isScreenSharing,
            default: !mediaState.isScreenSharing,
          }"
          title="Трансляция экрана"
          @click="toggleScreenShare"
        >
          <PixelIcon
            :name="mediaState.isScreenSharing ? 'screen-on' : 'screen-off'"
            variant="large"
          />
        </Button>
      </template>
      <template v-if="!previewMode" #replica>
        <ReplicaInput @submit="handleReplicaSubmit" />
      </template>
      <template #right>
        <Button
          v-if="settingsInCallMenu"
          variant="default"
          size="small"
          title="Настройки"
          @click="handleSettings"
        >
          <PixelIcon name="settings" variant="large" />
        </Button>
      </template>
      <template #widget-document>
        <Button
          variant="default"
          :class="{ active: isDocumentOpen }"
          :title="isDocumentOpen ? 'Скрыть документ' : 'Совместный документ'"
          @click="toggleDocument"
        >
          <PixelIcon name="document" variant="large" />
        </Button>
      </template>
      <template #widget-whiteboard>
        <Button
          variant="default"
          :class="{ active: isWhiteboardOpen }"
          :title="isWhiteboardOpen ? 'Скрыть доску' : 'Совместная доска'"
          @click="toggleWhiteboard"
        >
          <PixelIcon name="edit" variant="large" />
        </Button>
      </template>
      <template #widget-table_chat>
        <Button
          variant="default"
          :class="{ active: isTableChatOpen }"
          :title="isTableChatOpen ? 'Скрыть чат стола' : 'Чат стола'"
          @click="toggleTableChat"
        >
          <PixelIcon name="message" variant="large" />
        </Button>
      </template>
      <template #widget-table_dice>
        <Button
          variant="default"
          :class="{ active: isTableDiceOpen }"
          :title="isTableDiceOpen ? 'Скрыть кости' : 'Кости'"
          @click="toggleTableDice"
        >
          <PixelIcon name="dice" variant="large" />
        </Button>
      </template>
      <template #widget-soundbar>
        <Button
          variant="default"
          :class="{ active: isSoundBarOpen }"
          :title="
            isSoundBarOpen ? 'Скрыть звуки организации' : 'Звуки организации'
          "
          @click="toggleSoundBar"
        >
          <PixelIcon name="notes" variant="large" />
        </Button>
      </template>
    </CallMenu>

    <Teleport to="body">
      <div
        v-if="collaborationEnabled && isWhiteboardOpen && whiteboardFullscreen"
        class="room-fullscreen"
        role="dialog"
        aria-label="Совместная доска"
      >
        <Button
          variant="default"
          size="small"
          class="room-fullscreen__close"
          title="Закрыть доску"
          aria-label="Закрыть доску"
          @click="toggleWhiteboard"
        >
          <PixelIcon name="close" variant="large" />
        </Button>
        <div class="room-fullscreen__editor">
          <CollaborativeWhiteboardShell
            :participant-color="participantColorForDocument"
            :room-id="props.room?.id ?? null"
          />
        </div>
        <div class="room-fullscreen__menu-wrapper">
          <CallMenu
            display-room-type="round_table"
            :room-id="props.room?.id ?? null"
            :enabled-widget-ids="enabledRoundTableCallWidgets"
            :active-call-widget-ids="activeCallWidgetIds"
            storage-suffix="fullscreen-wb"
            menu-class="room-fullscreen__menu"
            @disconnect="handleDisconnect"
            @activate-call-widget="activateCallWidgetFromMenu"
          >
            <template #left>
              <Button
                :class="{
                  active: mediaState.isAudioEnabled,
                  default: !mediaState.isAudioEnabled,
                }"
                :title="
                  mediaState.isAudioEnabled
                    ? 'Выключить микрофон'
                    : 'Включить микрофон'
                "
                @click="toggleAudio"
              >
                <PixelIcon
                  :name="mediaState.isAudioEnabled ? 'mic-on' : 'mic-off'"
                  variant="large"
                />
              </Button>
              <Button
                :class="{
                  active: mediaState.isVideoEnabled,
                  default: !mediaState.isVideoEnabled,
                }"
                :title="
                  mediaState.isVideoEnabled
                    ? 'Выключить видео'
                    : 'Включить видео'
                "
                @click="toggleVideo"
              >
                <PixelIcon
                  :name="mediaState.isVideoEnabled ? 'video-on' : 'video-off'"
                  variant="large"
                />
              </Button>
              <Button
                v-if="!previewMode"
                :class="{
                  active: mediaState.isScreenSharing,
                  default: !mediaState.isScreenSharing,
                }"
                title="Трансляция экрана"
                @click="toggleScreenShare"
              >
                <PixelIcon
                  :name="
                    mediaState.isScreenSharing ? 'screen-on' : 'screen-off'
                  "
                  variant="large"
                />
              </Button>
            </template>
            <template v-if="!previewMode" #replica>
              <ReplicaInput @submit="handleReplicaSubmit" />
            </template>
            <template #right>
              <Button
                v-if="settingsInCallMenu"
                variant="default"
                size="small"
                title="Настройки"
                @click="handleSettings"
              >
                <PixelIcon name="settings" variant="large" />
              </Button>
            </template>
            <template #widget-document>
              <Button
                variant="default"
                :class="{ active: isDocumentOpen }"
                :title="
                  isDocumentOpen ? 'Скрыть документ' : 'Совместный документ'
                "
                @click="toggleDocument"
              >
                <PixelIcon name="document" variant="large" />
              </Button>
            </template>
            <template #widget-whiteboard>
              <Button
                variant="default"
                :class="{ active: isWhiteboardOpen }"
                :title="isWhiteboardOpen ? 'Скрыть доску' : 'Совместная доска'"
                @click="toggleWhiteboard"
              >
                <PixelIcon name="edit" variant="large" />
              </Button>
            </template>
            <template #widget-table_chat>
              <Button
                variant="default"
                :class="{ active: isTableChatOpen }"
                :title="isTableChatOpen ? 'Скрыть чат стола' : 'Чат стола'"
                @click="toggleTableChat"
              >
                <PixelIcon name="message" variant="large" />
              </Button>
            </template>
            <template #widget-table_dice>
              <Button
                variant="default"
                :class="{ active: isTableDiceOpen }"
                :title="isTableDiceOpen ? 'Скрыть кости' : 'Кости'"
                @click="toggleTableDice"
              >
                <PixelIcon name="dice" variant="large" />
              </Button>
            </template>
            <template #widget-soundbar>
              <SoundBar
                :org-id="props.room?.organization_id ?? null"
                :livekit-room="props.livekitRoom"
                :preview-mode="previewMode"
              />
            </template>
          </CallMenu>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="fullscreenParticipant"
        class="room-fullscreen"
        role="dialog"
        aria-label="Во весь экран"
        @click.self="closeFullscreen"
      >
        <Button
          variant="default"
          size="small"
          class="room-fullscreen__close"
          title="Закрыть полноэкранный режим"
          aria-label="Закрыть"
          @click="closeFullscreen"
        >
          <PixelIcon name="close" variant="large" />
        </Button>
        <div class="room-fullscreen__video">
          <VideoParticipant
            :participant="fullscreenParticipant"
            :participant-name="
              isLocal(fullscreenParticipant)
                ? props.participantName
                : (props.getDisplayName?.(fullscreenParticipant) ??
                  fullscreenParticipant.name ??
                  fullscreenParticipant.identity)
            "
            :participant-color="participantColorFor(fullscreenParticipant)"
            :is-speaking="
              fullscreenParticipant
                ? speakingIdentitySet.has(fullscreenParticipant.identity)
                : false
            "
            :replica-text="
              fullscreenParticipant
                ? replicaByParticipant[fullscreenParticipant.identity]?.text
                : undefined
            "
            :preferred-video-source="
              showFullscreenCameraPiP ? 'screen-share' : undefined
            "
            :on-tracks-updated="() => fullscreenTracksVersion++"
          />
        </div>
        <div
          v-if="
            showFullscreenSelfPiP &&
            fullscreenSelfPiPVisible &&
            localParticipant
          "
          class="room-fullscreen__pip"
          :style="fullscreenSelfPiPStyle"
          @pointerdown="fullscreenSelfPiPDraggable.handlePointerDown"
        >
          <Player
            mode="grid"
            :participant="localParticipant"
            :participant-name="props.participantName"
            :participant-color="
              localParticipant
                ? participantColorFor(localParticipant)
                : undefined
            "
            :is-speaking="
              fullscreenParticipant
                ? speakingIdentitySet.has(localParticipant.identity)
                : false
            "
            :show-full-size="false"
            :pip="false"
            :replica-text="
              replicaByParticipant[localParticipant?.identity]?.text
            "
          />
          <div
            data-pip-resize-handle
            class="room-fullscreen__pip-resize"
            title="Изменить размер"
            @pointerdown.stop="
              fullscreenSelfPiPDraggable.handleResizePointerDown
            "
          />
          <Button
            class="room-fullscreen__pip-close"
            variant="default"
            size="small"
            icon-size="28px"
            aria-label="Скрыть"
            title="Скрыть миниатюру"
            @click.stop="toggleFullscreenSelfPiPVisible"
          >
            <PixelIcon name="close" variant="small" />
          </Button>
        </div>
        <div
          v-if="showFullscreenCameraPiP && fullscreenParticipant"
          class="room-fullscreen__pip room-fullscreen__pip--remote-camera"
          :style="fullscreenCameraPiPStyle"
          @pointerdown="fullscreenCameraPiPDraggable.handlePointerDown"
        >
          <VideoParticipant
            :participant="fullscreenParticipant"
            :participant-name="
              isLocal(fullscreenParticipant)
                ? props.participantName
                : (props.getDisplayName?.(fullscreenParticipant) ??
                  fullscreenParticipant.name ??
                  fullscreenParticipant.identity)
            "
            :participant-color="participantColorFor(fullscreenParticipant)"
            :is-speaking="
              fullscreenParticipant
                ? speakingIdentitySet.has(fullscreenParticipant.identity)
                : false
            "
            :replica-text="
              fullscreenParticipant
                ? replicaByParticipant[fullscreenParticipant.identity]?.text
                : undefined
            "
            preferred-video-source="camera"
            :on-tracks-updated="() => fullscreenTracksVersion++"
          />
          <div
            data-pip-resize-handle
            class="room-fullscreen__pip-resize"
            title="Изменить размер"
            @pointerdown.stop="
              fullscreenCameraPiPDraggable.handleResizePointerDown
            "
          />
        </div>
        <Button
          v-if="false && showFullscreenSelfPiP && !fullscreenSelfPiPVisible"
          variant="default"
          size="small"
          class="room-fullscreen__show-pip"
          title="Показать свою миниатюру"
          @click="toggleFullscreenSelfPiPVisible"
        >
          <PixelIcon name="video-on" variant="small" />
          <span>Показать себя</span>
        </Button>
        <div ref="fullscreenMenuRef" class="room-fullscreen__menu-wrapper">
          <CallMenu
            display-room-type="round_table"
            :room-id="props.room?.id ?? null"
            :enabled-widget-ids="enabledFullscreenVideoCallWidgets"
            :active-call-widget-ids="activeCallWidgetIds"
            storage-suffix="fullscreen-video"
            menu-class="room-fullscreen__menu"
            @disconnect="handleDisconnect"
            @activate-call-widget="activateCallWidgetFromMenu"
          >
            <template #left>
              <Button
                :class="{
                  active: mediaState.isAudioEnabled,
                  default: !mediaState.isAudioEnabled,
                }"
                :title="
                  mediaState.isAudioEnabled
                    ? 'Выключить микрофон (M)'
                    : 'Включить микрофон (M)'
                "
                @click="toggleAudio"
              >
                <PixelIcon
                  :name="mediaState.isAudioEnabled ? 'mic-on' : 'mic-off'"
                  variant="large"
                />
              </Button>
              <Button
                :class="{
                  active: mediaState.isVideoEnabled,
                  default: !mediaState.isVideoEnabled,
                }"
                :title="
                  mediaState.isVideoEnabled
                    ? 'Выключить видео'
                    : 'Включить видео'
                "
                @click="toggleVideo"
              >
                <PixelIcon
                  :name="mediaState.isVideoEnabled ? 'video-on' : 'video-off'"
                  variant="large"
                />
              </Button>
              <Button
                v-if="!previewMode"
                :class="{
                  active: mediaState.isScreenSharing,
                  default: !mediaState.isScreenSharing,
                }"
                title="Трансляция экрана"
                @click="toggleScreenShare"
              >
                <PixelIcon
                  :name="
                    mediaState.isScreenSharing ? 'screen-on' : 'screen-off'
                  "
                  variant="large"
                />
              </Button>
            </template>
            <template v-if="!previewMode" #replica>
              <ReplicaInput @submit="handleReplicaSubmit" />
            </template>
            <template #widget-document>
              <Button
                variant="default"
                :class="{ active: isDocumentOpen }"
                :title="
                  isDocumentOpen ? 'Скрыть документ' : 'Совместный документ'
                "
                @click="toggleDocument"
              >
                <PixelIcon name="document" variant="large" />
              </Button>
            </template>
            <template #widget-whiteboard>
              <Button
                variant="default"
                :class="{ active: isWhiteboardOpen }"
                :title="isWhiteboardOpen ? 'Скрыть доску' : 'Совместная доска'"
                @click="toggleWhiteboard"
              >
                <PixelIcon name="edit" variant="large" />
              </Button>
            </template>
            <template #widget-table_chat>
              <Button
                variant="default"
                :class="{ active: isTableChatOpen }"
                :title="isTableChatOpen ? 'Скрыть чат стола' : 'Чат стола'"
                @click="toggleTableChat"
              >
                <PixelIcon name="message" variant="large" />
              </Button>
            </template>
            <template #widget-table_dice>
              <Button
                variant="default"
                :class="{ active: isTableDiceOpen }"
                :title="isTableDiceOpen ? 'Скрыть кости' : 'Кости'"
                @click="toggleTableDice"
              >
                <PixelIcon name="dice" variant="large" />
              </Button>
            </template>
            <template #widget-soundbar>
              <SoundBar
                :org-id="props.room?.organization_id ?? null"
                :livekit-room="props.livekitRoom"
                :preview-mode="previewMode"
              />
            </template>
          </CallMenu>
        </div>
      </div>
    </Teleport>

    <Modal
      v-model="isSettingsOpen"
      title="Настройки"
      :close-on-overlay-click="!hasUnsavedSettingsChanges"
      @close="handleModalClose"
    >
      <div class="settings-content">
        <div v-if="isAnonymousForSettings" class="settings-section">
          <h3 class="settings-section-title">Участник</h3>
          <div class="settings-item">
            <label class="settings-label">Ваше имя</label>
            <div class="settings-input-group">
              <input
                v-model="settingsParticipantName"
                type="text"
                class="settings-input"
                placeholder="Введите ваше имя"
              />
            </div>
          </div>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">Безопасность</h3>
          <div class="settings-item">
            <div class="settings-checkbox-group">
              <label class="settings-checkbox-label">
                <input
                  type="checkbox"
                  class="settings-checkbox checkbox-pixel"
                  :checked="e2eeState.isActive"
                  disabled
                />
                <span>End-to-End Encryption (E2EE)</span>
                <span
                  class="settings-status"
                  :class="{ active: e2eeState.isActive }"
                >
                  {{ e2eeState.isActive ? "Включено" : "Выключено" }}
                </span>
              </label>
            </div>
          </div>
        </div>

        <div v-if="room?.allow_anonymous_join" class="settings-section">
          <h3 class="settings-section-title">Комната</h3>
          <div class="settings-item">
            <label class="settings-label">Код комнаты</label>
            <div class="settings-code">{{ room?.short_code || "—" }}</div>
          </div>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">Совместная работа</h3>
          <div class="settings-item">
            <Switch
              v-model="settingsWhiteboardFullscreen"
              aria-label="Доска на весь экран"
            >
              <span>Открывать доску на весь экран</span>
            </Switch>
          </div>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">Видео</h3>
          <div class="settings-item">
            <label class="settings-label">Качество по умолчанию</label>
            <PixelSelect
              v-model="settingsDefaultVideoQuality"
              :options="[
                { value: '360p', label: '360p (экономный трафик)' },
                { value: '720p', label: '720p' },
                { value: '1080p', label: '1080p (максимум)' },
              ]"
              class="settings-quality-select"
              aria-label="Качество видео"
            />
          </div>
        </div>
        <AudioSettings ref="audioSettingsRef" />
        <div class="settings-section">
          <h3 class="settings-section-title">Звуковые уведомления</h3>
          <div class="settings-item">
            <Switch
              v-model="replicaTtsEnabled"
              aria-label="Озвучивать реплики (TTS)"
            >
              <span>Озвучивать реплики (TTS)</span>
            </Switch>
          </div>
        </div>
      </div>

      <template #footer>
        <Button type="text" variant="default" @click="handleCancelSettings">
          Отмена
        </Button>
        <Button
          type="text"
          variant="accent"
          :class="{ 'button--has-changes': hasUnsavedSettingsChanges }"
          @click="handleSaveSettings"
        >
          <PixelIcon
            v-if="hasUnsavedSettingsChanges"
            name="document"
            variant="small"
          />
          Сохранить
        </Button>
      </template>
    </Modal>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, provide, toRef } from "vue";
import { useMediaControl } from "@features/media-control";
import { useE2EE } from "@features/e2ee";
import { useConnectionIndicator } from "@features/room-connection";
import { SoundBar, isOrganizationSoundBarAvailable } from "@features/sound-bar";
import {
  useParticipantReplica,
  ReplicaInput,
} from "@features/participant-replica";
import {
  useTableCircleChat,
  tableCircleParticipantDisplayName,
} from "@features/table-circle";
import {
  Button,
  Modal,
  AudioSettings,
  PixelIcon,
  PixelSelect,
  Switch,
  Indicator,
  MeetCollabPanel,
} from "@shared/ui";
import { VideoParticipant, Player } from "@widgets/video-participant";
import { CallMenu } from "@widgets/call-menu";
import type { CallWidgetId } from "@features/call-widgets";
import {
  MEET_ROOM_COLLABORATION_KEY,
  useMeetRoomYCollaboration,
} from "@features/room-collaboration";
import { CollaborativeDocument } from "@widgets/collaborative-document";
import { CollaborativeWhiteboardShell } from "@widgets/collaborative-whiteboard";
import TableCirclePublicChat from "@widgets/room-table-circle/ui/TableCirclePublicChat.vue";
import TableCirclePublicTable from "@widgets/room-table-circle/ui/TableCirclePublicTable.vue";
import {
  setParticipantName,
  getStoredAudioInputDevice,
  getStoredVideoInputDevice,
  getStoredMediaState,
  setStoredMediaState,
  useDraggablePiP,
  evaluateFullscreenCameraPip,
  logFullscreenPipGateIfChanged,
  resetFullscreenPipGateLog,
  logFullscreenPip,
  useMeetingHotkeys,
  useTauriGlobalShortcuts,
  getReplicaTtsEnabled,
  setReplicaTtsEnabled,
  speakReplicaTextWithVoice,
  getAuthState,
  DEFAULT_PARTICIPANT_COLOR,
  parseParticipantColorFromMetadata,
  getStoredDefaultVideoQuality,
  setStoredDefaultVideoQuality,
  type VideoQualityLevel,
  toggleOutputMuted,
  getPushToTalkMode,
  readTableChatOpenForRoom,
  writeTableChatOpenForRoom,
  readTableDiceOpenForRoom,
  writeTableDiceOpenForRoom,
  readSoundBarPanelOpenForRoom,
  writeSoundBarPanelOpenForRoom,
} from "@shared/lib";
import type { ComponentPublicInstance } from "vue";
import type { Room as RoomEntity } from "@shared/entities";
import { RoomEvent } from "livekit-client";
import type {
  Room as LiveKitRoom,
  RemoteParticipant,
  LocalParticipant,
} from "livekit-client";

const props = defineProps<{
  room: RoomEntity | null;
  livekitRoom: LiveKitRoom | null;
  localParticipant?: LocalParticipant | null;
  remoteParticipants?: RemoteParticipant[];
  getDisplayName?: (p: RemoteParticipant | LocalParticipant) => string;
  participantName: string;
  apiBaseURL: string;
  showDocument?: boolean;
  previewMode?: boolean;
  settingsInCallMenu?: boolean;
  settingsInUpperMenu?: boolean;
  updateParticipantName?: (name: string) => void;
}>();

const soundBarAvailable = computed(() =>
  isOrganizationSoundBarAvailable(props.room),
);

const enabledRoundTableCallWidgets = computed<CallWidgetId[]>(() => {
  const ids: CallWidgetId[] = [
    "document",
    "whiteboard",
    "table_chat",
    "table_dice",
  ];
  if (soundBarAvailable.value) ids.push("soundbar");
  return ids;
});

const enabledFullscreenVideoCallWidgets = computed<CallWidgetId[]>(() => {
  const ids: CallWidgetId[] = [
    "document",
    "whiteboard",
    "table_chat",
    "table_dice",
  ];
  if (soundBarAvailable.value) ids.push("soundbar");
  return ids;
});

const emit = defineEmits<{
  disconnect: [];
  "update:participantName": [name: string];
}>();

const participantColorForDocument = computed(() => {
  const c = getAuthState()?.user?.color;
  if (c && c.trim() !== "") return c;
  return DEFAULT_PARTICIPANT_COLOR;
});

const collaborationEnabled = computed(() =>
  Boolean(props.room?.id && props.apiBaseURL),
);

const meetCollab = useMeetRoomYCollaboration({
  room: toRef(props, "room"),
  apiBaseURL: toRef(props, "apiBaseURL"),
  userId: toRef(props, "participantName"),
  userName: toRef(props, "participantName"),
  userColor: participantColorForDocument,
  enabled: collaborationEnabled,
});

provide(MEET_ROOM_COLLABORATION_KEY, meetCollab);

function participantColorFor(p: LocalParticipant | RemoteParticipant): string {
  const name =
    p.identity === localParticipant.value?.identity
      ? props.participantName
      : (props.getDisplayName?.(p) ??
        (p as RemoteParticipant).name ??
        p.identity);
  return parseParticipantColorFromMetadata(
    (p as { metadata?: string }).metadata,
    name,
  );
}

async function applyStoredDevices(): Promise<void> {
  await switchAudioInputDevice();
  if (mediaState.value.isVideoEnabled) {
    await switchVideoInputDevice();
  }
}

defineExpose({
  openCallSettings: handleSettings,
  applyStoredDevices,
});

const { state: e2eeState } = useE2EE(() => props.livekitRoom);

const livekitRoomRef = toRef(props, "livekitRoom");
const {
  connectionStatus,
  connectionLabel,
  connectionVariant,
  connectionIconName,
  connectionIndicatorVisible,
} = useConnectionIndicator(livekitRoomRef);

const replicaTtsEnabled = ref(getReplicaTtsEnabled());
const initialReplicaTtsEnabled = ref(replicaTtsEnabled.value);

const { replicaByParticipant, sendReplica } = useParticipantReplica(
  computed(() => props.livekitRoom),
  {
    speakReplica: (text, meta) => {
      if (replicaTtsEnabled.value) {
        speakReplicaTextWithVoice(text, meta);
      }
    },
  },
);

function handleReplicaSubmit(payload: {
  text: string;
  accept: () => void;
}): void {
  if (sendReplica(payload.text)) payload.accept();
}

const isDocumentOpen = ref(false);
function toggleDocument() {
  isDocumentOpen.value = !isDocumentOpen.value;
}

const WB_ROOM_OPEN_PREFIX = "nonza_meet_wb_open_";

function readStoredWhiteboardOpen(roomId: string | undefined): boolean {
  if (!roomId) return false;
  try {
    return localStorage.getItem(WB_ROOM_OPEN_PREFIX + roomId) === "1";
  } catch {
    return false;
  }
}

function writeStoredWhiteboardOpen(roomId: string | undefined, open: boolean) {
  if (!roomId) return;
  try {
    localStorage.setItem(WB_ROOM_OPEN_PREFIX + roomId, open ? "1" : "0");
  } catch {
    /* ignore */
  }
}

const isWhiteboardOpen = ref(false);

watch(
  () => [props.room?.id, collaborationEnabled.value] as const,
  ([id, collab]) => {
    if (!id || !collab) return;
    isWhiteboardOpen.value = readStoredWhiteboardOpen(id);
  },
  { immediate: true },
);

watch(
  () => [props.room?.id, isWhiteboardOpen.value] as const,
  () => {
    writeStoredWhiteboardOpen(props.room?.id, isWhiteboardOpen.value);
  },
);

function toggleWhiteboard() {
  isWhiteboardOpen.value = !isWhiteboardOpen.value;
}

const isTableChatOpen = ref(false);
function toggleTableChat() {
  isTableChatOpen.value = !isTableChatOpen.value;
}

const isTableDiceOpen = ref(false);
function toggleTableDice() {
  isTableDiceOpen.value = !isTableDiceOpen.value;
}

watch(
  () => props.room?.id,
  (id) => {
    if (!id) {
      isTableChatOpen.value = false;
      isTableDiceOpen.value = false;
      return;
    }
    isTableChatOpen.value = readTableChatOpenForRoom(id);
    isTableDiceOpen.value = readTableDiceOpenForRoom(id);
  },
  { immediate: true },
);

watch(
  () => [props.room?.id, isTableChatOpen.value] as const,
  () => {
    writeTableChatOpenForRoom(props.room?.id, isTableChatOpen.value);
  },
);

watch(
  () => [props.room?.id, isTableDiceOpen.value] as const,
  () => {
    writeTableDiceOpenForRoom(props.room?.id, isTableDiceOpen.value);
  },
);

const isSoundBarOpen = ref(false);

watch(
  () => [props.room?.id, soundBarAvailable.value] as const,
  ([id, available]) => {
    if (!id || !available) {
      isSoundBarOpen.value = false;
      return;
    }
    isSoundBarOpen.value = readSoundBarPanelOpenForRoom("round_table", id);
  },
  { immediate: true },
);

watch(
  () =>
    [props.room?.id, isSoundBarOpen.value, soundBarAvailable.value] as const,
  ([id, open, available]) => {
    if (!id || !available) return;
    writeSoundBarPanelOpenForRoom("round_table", id, open);
  },
);

function toggleSoundBar() {
  if (!soundBarAvailable.value) return;
  isSoundBarOpen.value = !isSoundBarOpen.value;
}

const activeCallWidgetIds = computed<CallWidgetId[]>(() => {
  const ids: CallWidgetId[] = [];
  if (isDocumentOpen.value) ids.push("document");
  if (isWhiteboardOpen.value) ids.push("whiteboard");
  if (isTableChatOpen.value) ids.push("table_chat");
  if (isTableDiceOpen.value) ids.push("table_dice");
  if (isSoundBarOpen.value && soundBarAvailable.value) ids.push("soundbar");
  return ids;
});

function activateCallWidgetFromMenu(id: CallWidgetId): void {
  switch (id) {
    case "document":
      toggleDocument();
      break;
    case "whiteboard":
      toggleWhiteboard();
      break;
    case "table_chat":
      toggleTableChat();
      break;
    case "table_dice":
      toggleTableDice();
      break;
    case "soundbar":
      toggleSoundBar();
      break;
    default:
      break;
  }
}

const localParticipant = computed<LocalParticipant | null>(() => {
  return props.localParticipant ?? props.livekitRoom?.localParticipant ?? null;
});

useTableCircleChat(
  () => localParticipant.value,
  () => props.livekitRoom,
  {
    roomId: () => props.room?.id,
    roomShortCode: () => props.room?.short_code,
    participantDisplayName: (p) =>
      tableCircleParticipantDisplayName(p, {
        localIdentity: localParticipant.value?.identity,
        participantName: props.participantName,
        getDisplayName: props.getDisplayName,
      }),
  },
);

const remoteParticipants = computed<RemoteParticipant[]>(() => {
  // Приоритет: используем props.remoteParticipants из useRoomConnection (уже реактивный через participantsVersion)
  if (props.remoteParticipants) {
    // Создаем новый массив для принудительной реактивности при изменении имен
    const result = props.remoteParticipants.map((p) => {
      // Принудительно читаем имя для реактивности
      const name = p.name;
      void name;
      return p;
    });
    return result;
  }
  if (!props.livekitRoom) return [];
  // Fallback: используем напрямую из livekitRoom
  return Array.from(props.livekitRoom.remoteParticipants.values());
});

// Круглый стол: все участники в одной сетке без лидера
// Используем computed с зависимостью от имен участников для реактивности
const participantsKey = ref(0); // Принудительный ключ для пересоздания компонентов
const roundTableParticipants = computed(() => {
  // Принудительно читаем ключ для реактивности
  void participantsKey.value;

  const list: (LocalParticipant | RemoteParticipant)[] = [];
  if (localParticipant.value) list.push(localParticipant.value);

  // Создаем новый массив с именами для реактивности
  const remotes = remoteParticipants.value.map((p) => {
    // Принудительно читаем имя для реактивности
    const name = p.name;
    void name;
    return p;
  });

  return [...list, ...remotes];
});

// Voice Activity Detection (VAD) from LiveKit: server detects who is speaking and sends
// updates via RoomEvent.ActiveSpeakersChanged; we map identities for the speaking border.
const speakingIdentitySet = ref<Set<string>>(new Set());
watch(
  () => props.livekitRoom,
  (room) => {
    speakingIdentitySet.value = new Set();
    if (!room) return;
    const handler = (speakers: Array<{ identity: string }>) => {
      speakingIdentitySet.value = new Set(speakers.map((s) => s.identity));
    };
    room.on(RoomEvent.ActiveSpeakersChanged, handler);
    return () => {
      room.off(RoomEvent.ActiveSpeakersChanged, handler);
    };
  },
  { immediate: true },
);

// Обработка изменения метаданных участников (включая имя)
watch(
  () => props.livekitRoom,
  (room) => {
    if (!room) return;

    const handleMetadataChanged = (
      _metadata: string | undefined,
      _participant: RemoteParticipant | LocalParticipant,
    ) => {
      participantsKey.value++;
    };

    room.on(RoomEvent.ParticipantMetadataChanged, handleMetadataChanged);

    return () => {
      room.off(RoomEvent.ParticipantMetadataChanged, handleMetadataChanged);
    };
  },
  { immediate: true },
);

const isLocal = (p: LocalParticipant | RemoteParticipant) =>
  localParticipant.value?.identity === p.identity;

function resolveParticipant(
  p: LocalParticipant | RemoteParticipant | null,
): LocalParticipant | RemoteParticipant | null {
  if (!p) return null;
  const room = props.livekitRoom;
  const fromRoom =
    room?.getParticipantByIdentity?.(p.identity) ??
    room?.remoteParticipants?.get?.(p.identity);
  return (fromRoom ?? p) as LocalParticipant | RemoteParticipant | null;
}

const fullscreenIdentity = ref<string | null>(null);

const fullscreenParticipant = computed(() => {
  const id = fullscreenIdentity.value;
  if (!id) return null;
  const p = roundTableParticipants.value.find((p) => p.identity === id) ?? null;
  return resolveParticipant(p);
});

function handleFullSize(identity: string) {
  fullscreenIdentity.value = identity;
  resetFullscreenPipGateLog();
  void nextTick(() => {
    const part = fullscreenParticipant.value;
    if (!part) return;
    const ev = evaluateFullscreenCameraPip(
      part,
      localParticipant.value?.identity,
    );
    logFullscreenPip("opened fullscreen", { identity, ...ev });
  });
}

function closeFullscreen() {
  fullscreenIdentity.value = null;
  fullscreenSelfPiPVisible.value = true;
  resetFullscreenPipGateLog();
}

const {
  state: mediaState,
  toggleVideo,
  toggleAudio,
  setAudioEnabled,
  toggleScreenShare,
  switchAudioInputDevice,
  switchVideoInputDevice,
} = useMediaControl(
  localParticipant,
  computed(() => props.livekitRoom),
);

const fullscreenMenuRef = ref<HTMLElement | null>(null);
const fullscreenSelfPiPVisible = ref(true);
const fullscreenSelfPiPDraggable = useDraggablePiP(undefined, undefined, {
  getBottomOffset: () => (fullscreenMenuRef.value?.offsetHeight ?? 88) + 36,
  defaultSide: "right",
  defaultVertical: "bottom",
});
const showFullscreenSelfPiP = computed(
  () => fullscreenParticipant.value && !isLocal(fullscreenParticipant.value!),
);
const fullscreenSelfPiPStyle = computed(() => ({
  left: fullscreenSelfPiPDraggable.position.value.x + "px",
  top: fullscreenSelfPiPDraggable.position.value.y + "px",
  width: fullscreenSelfPiPDraggable.size.value.width + "px",
  height: fullscreenSelfPiPDraggable.size.value.height + "px",
}));

function toggleFullscreenSelfPiPVisible() {
  fullscreenSelfPiPVisible.value = !fullscreenSelfPiPVisible.value;
}

function participantHasBothCameraAndScreen(
  p: LocalParticipant | RemoteParticipant | null,
): boolean {
  const participant = resolveParticipant(p);
  const ev = evaluateFullscreenCameraPip(
    participant,
    localParticipant.value?.identity,
  );
  logFullscreenPipGateIfChanged(participant?.identity ?? undefined, ev);
  return ev.show;
}

const fullscreenTracksVersion = ref(0);

watch(
  () => [props.livekitRoom, fullscreenIdentity.value] as const,
  ([room, identity]) => {
    if (!room || !identity) return;
    const bump = () => {
      fullscreenTracksVersion.value++;
    };
    const onTrackPublished = (
      _pub: unknown,
      participant: { identity: string },
    ) => {
      if (participant.identity === identity) bump();
    };
    const onTrackUnpublished = (
      _pub: unknown,
      participant: { identity: string },
    ) => {
      if (participant.identity === identity) bump();
    };
    room.on(RoomEvent.TrackPublished, onTrackPublished);
    room.on(RoomEvent.TrackUnpublished, onTrackUnpublished);
    return () => {
      room.off(RoomEvent.TrackPublished, onTrackPublished);
      room.off(RoomEvent.TrackUnpublished, onTrackUnpublished);
    };
  },
);

const fullscreenCameraPiPDraggable = useDraggablePiP(undefined, undefined, {
  getBottomOffset: () => (fullscreenMenuRef.value?.offsetHeight ?? 88) + 36,
  defaultSide: "left",
  defaultVertical: "top",
});
const fullscreenCameraPiPStyle = computed(() => ({
  left: fullscreenCameraPiPDraggable.position.value.x + "px",
  top: fullscreenCameraPiPDraggable.position.value.y + "px",
  width: fullscreenCameraPiPDraggable.size.value.width + "px",
  height: fullscreenCameraPiPDraggable.size.value.height + "px",
}));
const showFullscreenCameraPiP = computed(() => {
  const tracksVersion = fullscreenTracksVersion.value;
  const p = fullscreenParticipant.value;
  return (
    tracksVersion >= 0 && p !== null && participantHasBothCameraAndScreen(p)
  );
});

const handleDisconnect = () => {
  emit("disconnect");
};

useMeetingHotkeys({
  toggleAudio,
  toggleVideo,
  toggleScreenShare: props.previewMode ? undefined : toggleScreenShare,
  leaveRoom: handleDisconnect,
  setAudioEnabled,
  enabled: () => !!props.livekitRoom,
});
useTauriGlobalShortcuts({
  toggleAudio,
  toggleVideo,
  toggleScreenShare: props.previewMode ? undefined : toggleScreenShare,
  leaveRoom: handleDisconnect,
  toggleOutputMute: toggleOutputMuted,
  setAudioEnabled,
  enabled: () => !!props.livekitRoom,
});

const initialMediaStateApplied = ref(false);
watch(
  [() => props.livekitRoom, () => props.room?.short_code],
  ([room, shortCode]) => {
    if (!room || !shortCode) {
      initialMediaStateApplied.value = false;
      return;
    }
    if (initialMediaStateApplied.value) return;
    initialMediaStateApplied.value = true;
    const stored = getStoredMediaState(shortCode);
    nextTick(() => {
      if (
        stored.micEnabled &&
        !mediaState.value.isAudioEnabled &&
        !getPushToTalkMode()
      ) {
        toggleAudio();
      }
      if (stored.videoEnabled && !mediaState.value.isVideoEnabled) {
        toggleVideo();
      }
    });
  },
  { immediate: true },
);

watch(
  [
    () => mediaState.value.isAudioEnabled,
    () => mediaState.value.isVideoEnabled,
  ],
  () => {
    const code = props.room?.short_code;
    if (code) {
      setStoredMediaState(code, {
        micEnabled: mediaState.value.isAudioEnabled,
        videoEnabled: mediaState.value.isVideoEnabled,
      });
    }
  },
);

const isSettingsOpen = ref(false);
const audioSettingsRef = ref<ComponentPublicInstance | null>(null);
const initialParticipantName = ref(props.participantName);
const settingsParticipantName = ref(props.participantName);
const initialDefaultVideoQuality = ref<VideoQualityLevel>(
  getStoredDefaultVideoQuality(),
);
const settingsDefaultVideoQuality = ref<VideoQualityLevel>(
  getStoredDefaultVideoQuality(),
);

const WB_FULLSCREEN_KEY = "nonza_settings_wb_fullscreen";

function readWbFullscreen(): boolean {
  try {
    const v = localStorage.getItem(WB_FULLSCREEN_KEY);
    if (v === null) return false;
    return v === "1";
  } catch {
    return false;
  }
}

function writeWbFullscreen(v: boolean) {
  try {
    localStorage.setItem(WB_FULLSCREEN_KEY, v ? "1" : "0");
  } catch {
    /* ignore */
  }
}

const whiteboardFullscreen = ref(readWbFullscreen());
const initialWhiteboardFullscreen = ref(readWbFullscreen());
const settingsWhiteboardFullscreen = ref(readWbFullscreen());

const isAnonymousForSettings = computed(() => !getAuthState()?.user);

const hasUnsavedSettingsChanges = computed(() => {
  const nameChanged =
    isAnonymousForSettings.value &&
    settingsParticipantName.value.trim() !==
      initialParticipantName.value.trim();

  let audioChanged = false;
  if (
    audioSettingsRef.value &&
    typeof (audioSettingsRef.value as any).hasUnsavedChanges === "function"
  ) {
    audioChanged = (audioSettingsRef.value as any).hasUnsavedChanges();
  }

  const ttsChanged = replicaTtsEnabled.value !== initialReplicaTtsEnabled.value;
  const videoQualityChanged =
    settingsDefaultVideoQuality.value !== initialDefaultVideoQuality.value;
  const wbFullscreenChanged =
    settingsWhiteboardFullscreen.value !== initialWhiteboardFullscreen.value;

  return (
    nameChanged ||
    audioChanged ||
    ttsChanged ||
    videoQualityChanged ||
    wbFullscreenChanged
  );
});

watch(
  () => props.participantName,
  (name) => {
    if (name) {
      settingsParticipantName.value = name;
      initialParticipantName.value = name;
    }
  },
  { immediate: true },
);

function handleSettings() {
  settingsParticipantName.value = initialParticipantName.value;
  replicaTtsEnabled.value = initialReplicaTtsEnabled.value;
  settingsDefaultVideoQuality.value = initialDefaultVideoQuality.value;
  settingsWhiteboardFullscreen.value = initialWhiteboardFullscreen.value;
  if (
    audioSettingsRef.value &&
    typeof (audioSettingsRef.value as any).resetSettings === "function"
  ) {
    (audioSettingsRef.value as any).resetSettings();
  }
  isSettingsOpen.value = true;
}

async function handleSaveSettings() {
  try {
    if (isAnonymousForSettings.value && settingsParticipantName.value.trim()) {
      const newName = settingsParticipantName.value.trim();
      setParticipantName(newName);
      initialParticipantName.value = newName;

      emit("update:participantName", newName);

      nextTick(() => {
        if (props.updateParticipantName) {
          props.updateParticipantName(newName);
        } else if (localParticipant.value) {
          try {
            localParticipant.value.setName(newName);
          } catch (err) {
            console.error("Failed to update name in LiveKit:", err);
          }
        }
      });
    }

    let audioSettingsChanged = false;
    let videoSettingsChanged = false;
    if (
      audioSettingsRef.value &&
      typeof (audioSettingsRef.value as any).getSettings === "function"
    ) {
      const currentSettings = (audioSettingsRef.value as any).getSettings();
      const savedInput = getStoredAudioInputDevice() || "";
      const savedVideo = getStoredVideoInputDevice() || "";
      audioSettingsChanged = currentSettings.inputDevice !== savedInput;
      videoSettingsChanged =
        (currentSettings.videoDevice ?? "") !== (savedVideo ?? "");
    }

    if (
      audioSettingsRef.value &&
      typeof (audioSettingsRef.value as any).saveSettings === "function"
    ) {
      await (audioSettingsRef.value as any).saveSettings();
    }

    if (audioSettingsChanged) {
      try {
        await switchAudioInputDevice();
      } catch (error) {
        console.error("Failed to switch audio device:", error);
      }
    }

    if (videoSettingsChanged && mediaState.value.isVideoEnabled) {
      try {
        await switchVideoInputDevice();
      } catch (error) {
        console.error("Failed to switch video device:", error);
      }
    }

    if (replicaTtsEnabled.value !== initialReplicaTtsEnabled.value) {
      setReplicaTtsEnabled(replicaTtsEnabled.value);
      initialReplicaTtsEnabled.value = replicaTtsEnabled.value;
    }

    if (
      settingsDefaultVideoQuality.value !== initialDefaultVideoQuality.value
    ) {
      setStoredDefaultVideoQuality(settingsDefaultVideoQuality.value);
      initialDefaultVideoQuality.value = settingsDefaultVideoQuality.value;
    }

    if (
      settingsWhiteboardFullscreen.value !== initialWhiteboardFullscreen.value
    ) {
      writeWbFullscreen(settingsWhiteboardFullscreen.value);
      whiteboardFullscreen.value = settingsWhiteboardFullscreen.value;
      initialWhiteboardFullscreen.value = settingsWhiteboardFullscreen.value;
    }

    isSettingsOpen.value = false;
  } catch (error) {
    console.error("Failed to save settings:", error);
    // Можно показать уведомление об ошибке
  }
}

function handleCancelSettings() {
  if (isAnonymousForSettings.value) {
    settingsParticipantName.value = initialParticipantName.value;
  }
  replicaTtsEnabled.value = initialReplicaTtsEnabled.value;
  settingsDefaultVideoQuality.value = initialDefaultVideoQuality.value;
  settingsWhiteboardFullscreen.value = initialWhiteboardFullscreen.value;
  if (
    audioSettingsRef.value &&
    typeof (audioSettingsRef.value as any).resetSettings === "function"
  ) {
    (audioSettingsRef.value as any).resetSettings();
  }
  isSettingsOpen.value = false;
}

function handleModalClose() {
  // Если есть несохраненные изменения, спрашиваем подтверждение
  if (hasUnsavedSettingsChanges.value) {
    if (
      confirm(
        "У вас есть несохраненные изменения. Вы уверены, что хотите закрыть?",
      )
    ) {
      handleCancelSettings();
    }
  } else {
    isSettingsOpen.value = false;
  }
}
</script>

<style scoped>
.round-table-room {
  flex: 1;
  min-height: 0;
}

.round-table-room :deep(.menu) {
  z-index: 100;
}

.room-info h2 {
  margin: 0;
  font-size: 1.5rem;
  font-weight: 400;
  letter-spacing: 0.02em;
}

.round-table-content {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  gap: 0px;
}

.round-table-collab {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 0 0 auto;
  width: 100%;
  min-height: 0;
  max-height: calc(100dvh - 200px);
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding-bottom: calc(110px + env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
  isolation: isolate;
}

.round-table-document,
.round-table-whiteboard,
.round-table-table-chat,
.round-table-table-dice,
.round-table-soundbar {
  position: relative;
  z-index: 0;
  flex: 0 0 auto;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  box-sizing: border-box;
}

.round-table-document {
  display: flex;
  flex-direction: column;
  min-height: 320px;
  height: min(50vh, 480px);
  max-height: min(50vh, 480px);
  padding: 20px 20px 0 0;
  margin-bottom: 0;
}

.round-table-whiteboard {
  display: flex;
  flex-direction: column;
  min-height: 340px;
  height: min(52vh, 480px);
  max-height: min(52vh, 480px);
  padding: 10px 20px 0 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.round-table-whiteboard:first-child {
  padding-top: 20px;
  border-top: none;
}

.round-table-whiteboard :deep(.wb-shell) {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  max-height: 100%;
}

.round-table-table-chat,
.round-table-table-dice {
  display: flex;
  flex-direction: column;
  min-height: 240px;
  height: min(38vh, 360px);
  max-height: min(38vh, 360px);
  padding: 10px 20px 0 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.round-table-table-chat:first-child,
.round-table-table-dice:first-child {
  padding-top: 20px;
  border-top: none;
}

.round-table-soundbar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: none;
  padding: 10px 20px 0 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  overflow: visible;
}

.round-table-soundbar:first-child {
  padding-top: 20px;
  border-top: none;
}

.round-table-soundbar :deep(.sound-bar__surface--panel) {
  background: transparent;
  border: none;
  box-shadow: none;
}

.round-table-document :deep(.meet-collab-panel),
.round-table-table-chat :deep(.meet-collab-panel),
.round-table-table-dice :deep(.meet-collab-panel) {
  flex: 1 1 auto;
  height: 100%;
  min-height: 0;
  max-height: 100%;
}

@media (min-width: 768px) {
  .round-table-content {
    flex-direction: row;
    align-items: stretch;
  }

  .round-table-content > .call-grid {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
  }

  .round-table-collab {
    width: 400px;
    flex: 0 0 400px;
    align-self: stretch;
    max-height: none;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding-bottom: calc(100px + env(safe-area-inset-bottom, 0px));
  }

  .round-table-document {
    height: min(46vh, 440px);
    max-height: min(46vh, 440px);
  }

  .round-table-whiteboard {
    height: min(50vh, 480px);
    max-height: min(50vh, 480px);
  }

  .round-table-table-chat,
  .round-table-table-dice {
    height: min(38vh, 360px);
    max-height: min(38vh, 360px);
  }
}

@media (max-width: 480px) {
  .round-table-document {
    flex: 0 0 auto;
    width: 100%;
    max-width: 100%;
    min-height: 280px;
  }
}

@media (max-width: 767px) {
  .round-table-content {
    -webkit-overflow-scrolling: touch;
    padding-bottom: calc(128px + env(safe-area-inset-bottom, 0px));
    padding-left: max(0px, env(safe-area-inset-left, 0px));
    padding-right: max(0px, env(safe-area-inset-right, 0px));
  }

  .round-table-content > .call-grid {
    flex: 0 0 auto;
    min-height: auto;
    max-height: none;
    overflow: visible;
    overflow-y: visible;
    padding: 10px 12px 16px;
    gap: 12px;
  }

  .round-table-collab {
    padding-bottom: calc(28px + env(safe-area-inset-bottom, 0px));
    max-height: none;
    overflow-x: hidden;
    overflow-y: auto;
    gap: 10px;
  }

  .round-table-document,
  .round-table-whiteboard,
  .round-table-table-chat,
  .round-table-table-dice,
  .round-table-soundbar {
    padding-left: max(12px, env(safe-area-inset-left, 0px));
    padding-right: max(12px, env(safe-area-inset-right, 0px));
    padding-top: 10px;
  }

  .round-table-document {
    height: min(48vh, 420px);
    max-height: min(48vh, 420px);
  }

  .round-table-whiteboard {
    height: auto;
    min-height: 0;
    max-height: none;
  }

  .round-table-whiteboard :deep(.wb-shell) {
    height: auto;
    max-height: none;
  }

  .round-table-table-chat,
  .round-table-table-dice {
    height: min(40vh, 340px);
    max-height: min(40vh, 340px);
  }

  .round-table-document :deep(.meet-collab-panel),
  .round-table-table-chat :deep(.meet-collab-panel),
  .round-table-table-dice :deep(.meet-collab-panel) {
    border-width: 3px;
  }

  .room-info h2 {
    font-size: clamp(1.35rem, 6vw, 1.7rem);
    letter-spacing: 0.05em;
  }
}
</style>
