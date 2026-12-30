"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const Name = createContext<string | null>(null);
const SetName = createContext<(name: string | null) => void>(() => {});

/** Lets a record's page tell the breadcrumb what the record is called. */
export function RecordNameProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<string | null>(null);
  return (
    <SetName value={setName}>
      <Name value={name}>{children}</Name>
    </SetName>
  );
}

export const useRecordName = () => useContext(Name);

/** Put this on the page of one record. The breadcrumb ends with its name. */
export function RecordName({ name }: { name: string }) {
  const set = useContext(SetName);
  useEffect(() => {
    set(name);
    return () => set(null);
  }, [name, set]);
  return null;
}
