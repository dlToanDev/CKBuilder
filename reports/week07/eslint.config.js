import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist", "data", "node_modules"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ["src/**", "tests/**"], languageOptions: { globals: globals.node } },
  {
    files: ["frontend/src/**"],
    languageOptions: { globals: globals.browser },
    extends: [reactHooks.configs.flat.recommended],
  },
  { rules: { "max-lines": ["error", 1500] } },
]);
