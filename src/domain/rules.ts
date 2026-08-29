import type {
  CashReconciliation,
  EventItem,
  EventReadiness,
  RoomState,
  TaskInstance,
  TaskStatus,
} from "./types";

const transitions: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ["IN_PROGRESS"],
  IN_PROGRESS: ["SUBMITTED"],
  SUBMITTED: ["VERIFIED", "REJECTED"],
  REJECTED: ["IN_PROGRESS"],
  VERIFIED: [],
};

export function canTransitionTask(from: TaskStatus, to: TaskStatus) {
  return transitions[from].includes(to);
}

export function canVerifyTask(task: TaskInstance, actor: string) {
  if (task.status !== "SUBMITTED") return false;
  if (task.verificationPolicy === "SELF") return true;
  return actor !== task.owner;
}

export function calculateCashReconciliation(
  released: number,
  receipts: number,
  returned: number,
): CashReconciliation {
  const accounted = receipts + returned;
  return {
    released,
    receipts,
    returned,
    accounted,
    variance: released - accounted,
  };
}

export function eventReadiness(items: EventItem[]): EventReadiness {
  if (items.some((item) => item.state === "BLOCKER")) return "BLOCKER";
  if (items.some((item) => item.state === "AT_RISK")) return "AT_RISK";
  return "READY";
}

const priority: Record<RoomState, number> = {
  UNKNOWN: -1,
  OCCUPIED: 0,
  READY: 1,
  CLEANING: 2,
  INSPECTION_DUE: 3,
  AT_RISK: 4,
  SPECIAL_HOLD: 5,
  BLOCKED: 6,
  BED_BUG_CONTAINMENT: 7,
};

export function resolveRoomState(states: RoomState[]): RoomState {
  if (!states.length) return "UNKNOWN";
  return [...states].sort((a, b) => priority[b] - priority[a])[0];
}
