import tseslint from "typescript-eslint";

export default [
  { ignores: ["dist", "work", "**/target"] },
  ...tseslint.configs.recommended,
];
