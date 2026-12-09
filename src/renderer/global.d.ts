import type { LecternApi } from '../shared/api';

declare global {
  interface Window {
    readonly lectern: LecternApi;
  }
}

export {};
