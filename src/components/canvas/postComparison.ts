import type { DrawingLayer } from '../../types/harmony';
import { create } from 'zustand';

// View-only, never serialized with the scene or used by export.
export const usePostComparison = create<{ owner: symbol | null; preview?: (layers:DrawingLayer[])=>DrawingLayer[] }>(() => ({ owner: null }));

export function holdOriginal(owner: symbol) {
  usePostComparison.setState({ owner });
}

export function releaseOriginal(owner: symbol) {
  if (usePostComparison.getState().owner === owner) {
    usePostComparison.setState({ owner: null });
  }
}
