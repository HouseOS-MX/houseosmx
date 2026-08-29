"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { seedRuntime } from "@/simulator/seed";
import type { RuntimeState, SimulationScenario, TaskStatus, UiRole } from "@/domain/types";
import { canTransitionTask } from "@/domain/rules";

const STORAGE_KEY = "houseos-v0.1-runtime";

function normalizeStored(parsed: Partial<RuntimeState>): RuntimeState {
  return {
    ...seedRuntime,
    ...parsed,
    role: parsed.role ?? seedRuntime.role,
    simulation: { ...seedRuntime.simulation, ...(parsed.simulation ?? {}) },
    rooms: { ...seedRuntime.rooms, ...(parsed.rooms ?? {}) },
    tasks: parsed.tasks ?? seedRuntime.tasks,
    eventItems: parsed.eventItems ?? seedRuntime.eventItems,
    cashRequests: parsed.cashRequests ?? seedRuntime.cashRequests,
    cashSources: { ...seedRuntime.cashSources, ...(parsed.cashSources ?? {}) },
  };
}

function applySimulationEffects(current: RuntimeState, minute: number, scenario: SimulationScenario): RuntimeState {
  const next = { ...current, simulation: { ...current.simulation, minute, scenario } };
  const rooms = { ...current.rooms };
  let eventItems = current.eventItems.map(x => ({ ...x }));

  if (minute >= 11 * 60 + 20 && minute < 13 * 60 + 50) {
    rooms["room-23"] = scenario === "RECOVERY" ? "CLEANING" : "AT_RISK";
  }
  if (minute >= 13 * 60 + 50) {
    rooms["room-23"] = scenario === "STRESS" ? "AT_RISK" : "READY";
  }
  if (minute >= 17 * 60 + 30) {
    eventItems = eventItems.map(item => item.id === "sound" ? { ...item, state: scenario === "STRESS" ? "BLOCKER" : "READY" } : item);
  }
  if (minute >= 19 * 60 && scenario === "STRESS") {
    rooms["room-24"] = "AT_RISK";
  }
  if (minute >= 23 * 60 && scenario === "RECOVERY") {
    rooms["room-24"] = "READY";
  }

  const occupiedBeds = scenario === "STRESS" ? 116 : scenario === "RECOVERY" ? 101 : 105;
  const cleaningRequiredHours = scenario === "STRESS" ? 27.5 : scenario === "RECOVERY" ? 18.5 : 21.5;
  const cleaningAvailableHours = scenario === "STRESS" ? 21 : 24;

  return {
    ...next,
    rooms,
    eventItems,
    simulation: {
      ...next.simulation,
      occupiedBeds,
      cleaningRequiredHours,
      cleaningAvailableHours,
    },
  };
}

type RuntimeContextValue = {
  state: RuntimeState;
  reset: () => void;
  setRole: (role: UiRole) => void;
  advanceSimulation: (minutes: number) => void;
  setScenario: (scenario: SimulationScenario) => void;
  setSimulationPlaying: (playing: boolean) => void;
  generatePlan: (populate?: boolean) => void;
  transitionTask: (id: string, status: TaskStatus) => void;
  verifyTask: (id: string) => void;
  rejectTask: (id: string, reason: string) => void;
};

const RuntimeContext = createContext<RuntimeContextValue | null>(null);

export function HouseRuntimeProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState(seedRuntime);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try { setState(normalizeStored(JSON.parse(stored))); } catch { /* keep seed */ }
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (!state.simulation.playing) return;
    const timer = window.setInterval(() => {
      setState(current => {
        const minute = Math.min(current.simulation.minute + 15, 24 * 60 - 1);
        const applied = applySimulationEffects(current, minute, current.simulation.scenario);
        return minute >= 24 * 60 - 1 ? { ...applied, simulation: { ...applied.simulation, playing: false } } : applied;
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [state.simulation.playing]);

  const value = useMemo<RuntimeContextValue>(() => ({
    state,
    reset: () => setState(seedRuntime),
    setRole: (role) => setState(current => ({ ...current, role })),
    advanceSimulation: (minutes) => setState(current => applySimulationEffects(current, Math.min(24 * 60 - 1, current.simulation.minute + minutes), current.simulation.scenario)),
    setScenario: (scenario) => setState(current => applySimulationEffects(current, current.simulation.minute, scenario)),
    setSimulationPlaying: (playing) => setState(current => ({ ...current, simulation: { ...current.simulation, playing } })),
    generatePlan: (populate = false) => setState(current => ({
      ...current,
      simulation: { ...current.simulation, generatedPlan: true, populatedChecklists: populate || current.simulation.populatedChecklists },
    })),
    transitionTask: (id, status) => setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id && canTransitionTask(task.status, status) ? { ...task, status } : task),
    })),
    verifyTask: (id) => setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id && task.status === "SUBMITTED" ? { ...task, status: "VERIFIED" } : task),
      rooms: id === "task-turnover-23" ? { ...current.rooms, "room-23": "READY" } : current.rooms,
    })),
    rejectTask: (id, reason) => setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id && task.status === "SUBMITTED" ? { ...task, status: "REJECTED", rejectionReason: reason } : task),
      rooms: id === "task-turnover-23" ? { ...current.rooms, "room-23": "AT_RISK" } : current.rooms,
    })),
  }), [state]);

  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
}

export function useHouseRuntime() {
  const value = useContext(RuntimeContext);
  if (!value) throw new Error("useHouseRuntime must be used inside HouseRuntimeProvider");
  return value;
}
