"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { seedRuntime } from "@/simulator/seed";
import type { RuntimeState, TaskStatus } from "@/domain/types";
import { canTransitionTask } from "@/domain/rules";

const STORAGE_KEY = "houseos-v0.1-runtime";

type RuntimeContextValue = {
  state: RuntimeState;
  reset: () => void;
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
      try { setState(JSON.parse(stored)); } catch { /* keep seed */ }
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const value = useMemo<RuntimeContextValue>(() => ({
    state,
    reset: () => setState(seedRuntime),
    transitionTask: (id, status) => setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id && canTransitionTask(task.status, status) ? { ...task, status } : task),
    })),
    verifyTask: (id) => setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id && task.status === "SUBMITTED" ? { ...task, status: "VERIFIED" } : task),
    })),
    rejectTask: (id, reason) => setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === id && task.status === "SUBMITTED" ? { ...task, status: "REJECTED", rejectionReason: reason } : task),
    })),
  }), [state]);

  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>;
}

export function useHouseRuntime() {
  const value = useContext(RuntimeContext);
  if (!value) throw new Error("useHouseRuntime must be used inside HouseRuntimeProvider");
  return value;
}
