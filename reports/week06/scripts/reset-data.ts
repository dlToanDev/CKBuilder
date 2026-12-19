// Deletes the local order stores of lessons 05 and 06 (week06/data/). Fiber state is untouched.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { WEEK06_DIR } from "../shared/config.js";

for (const file of ["orders-lesson05.json", "orders-checkout.json"]) {
  rmSync(join(WEEK06_DIR, "data", file), { force: true });
  console.log(`removed data/${file}`);
}
