import { createContext, useContext, type ReactNode } from 'react';

export const CompactProperties = createContext(false);

export function PropertyOptions({ title, children }: { title: string; children: ReactNode }) {
  return useContext(CompactProperties)
    ? <details className="brush-pressure"><summary>{title}</summary>{children}</details>
    : <>{children}</>;
}
