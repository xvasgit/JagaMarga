// Route controller for "/roads/" — Public Roads & Reports Directory.

import { initRoadsDirectory } from "../roads.js";

export function mount() {
  const directory = initRoadsDirectory();
  directory.load();
  return {
    destroy() {
      directory.destroy?.();
    },
  };
}
