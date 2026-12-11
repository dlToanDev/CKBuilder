import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "data"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Untrusted Spore content must never be injected as HTML
      "no-restricted-syntax": [
        "error",
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: "Unsafe HTML rendering is forbidden" },
      ],
    },
  },
  // Browser code: no stray logging (terminal scripts/server print reports by design)
  { files: ["src/**/*.{ts,tsx}"], rules: { "no-console": ["warn", { allow: ["warn", "error"] }] } }
);
