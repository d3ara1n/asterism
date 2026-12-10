import { AlarmClock, Timer as TimerIcon, Pause, Play, RotateCcw, Settings2, Power, PowerOff } from "lucide-react";
import { cardRenderer, creationEntry, toolRenderer, type RendererModule } from "@asterism-app/sdk/renderer";
import { scheduleMessages as messages } from "../messages/schedules";
import { scheduleCard as appearance } from "../shared/card-appearance";
import { Alarm, AlarmView, CreateAlarm, CreateTimer, Timer, TimerView, AlarmGet, AlarmSet, AlarmEnable, AlarmDisable,
  TimerGet, TimerSet, TimerStart, TimerPause, TimerReset } from "./contract";
import { TimerCard } from "./TimerCard";
import { AlarmCard } from "./AlarmCard";
import { alarmDisableViews, alarmEnableViews, alarmGetViews, alarmSetViews,
  timerGetViews, timerPauseViews, timerResetViews, timerSetViews, timerStartViews } from "./tool-views";

export default {
  resources: [
    { kind: Timer.kind, label: messages.timer, icon: <TimerIcon size={16} />, card: appearance },
    { kind: Alarm.kind, label: messages.alarm, icon: <AlarmClock size={16} />, card: appearance },
  ],
  cards: [cardRenderer(TimerView, { ...appearance, Body: TimerCard }), cardRenderer(AlarmView, { ...appearance, Body: AlarmCard })],
  // New schedules start inactive with default settings; they are configured on the card's back.
  creations: [
    creationEntry(CreateTimer, { id: CreateTimer.id, label: messages.timer, icon: <TimerIcon size={16} />,
      group: "resources", triggers: { menu: { initialInput: {} } } }),
    creationEntry(CreateAlarm, { id: CreateAlarm.id, label: messages.alarm, icon: <AlarmClock size={16} />,
      group: "resources", triggers: { menu: { initialInput: {} } } }),
  ],
  // Schedule operations complete synchronously: input and execution use the default header, and only results have a view.
  tools: [
    toolRenderer(TimerGet, { label: messages.timerGet, icon: <TimerIcon size={14} />, ...timerGetViews }),
    toolRenderer(TimerSet, { label: messages.timerSet, icon: <Settings2 size={14} />, ...timerSetViews }),
    toolRenderer(TimerStart, { label: messages.timerStart, icon: <Play size={14} />, ...timerStartViews }),
    toolRenderer(TimerPause, { label: messages.timerPause, icon: <Pause size={14} />, ...timerPauseViews }),
    toolRenderer(TimerReset, { label: messages.timerReset, icon: <RotateCcw size={14} />, ...timerResetViews }),
    toolRenderer(AlarmGet, { label: messages.alarmGet, icon: <AlarmClock size={14} />, ...alarmGetViews }),
    toolRenderer(AlarmSet, { label: messages.alarmSet, icon: <Settings2 size={14} />, ...alarmSetViews }),
    toolRenderer(AlarmEnable, { label: messages.alarmEnable, icon: <Power size={14} />, ...alarmEnableViews }),
    toolRenderer(AlarmDisable, { label: messages.alarmDisable, icon: <PowerOff size={14} />, ...alarmDisableViews }),
  ],
} satisfies RendererModule;
