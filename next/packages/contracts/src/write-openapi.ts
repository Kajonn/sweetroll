// Writes the committed copy of the API contract: npm run openapi, from next/.
import { writeFileSync } from "node:fs";

import { openApiText } from "./openapi.ts";

writeFileSync(new URL("../openapi.json", import.meta.url), openApiText());
