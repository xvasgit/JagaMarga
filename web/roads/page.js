// Entry script for "/roads/" — Public Roads & Reports Directory.

import { mountShell } from "../components/shell.js";
import { initRoadsDirectory } from "../roads.js";

mountShell("roads");
const directory = initRoadsDirectory();
directory.load();
