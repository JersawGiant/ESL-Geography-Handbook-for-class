import { mountShell } from "../shared/shell.js";
import { mountTerrain } from "../shared/terrain.js";
import { mountMap } from "./map.js";
import { mountCoverMotion } from "./cover-motion.js";

mountShell("home");
void mountTerrain();
mountCoverMotion();
void mountMap();
