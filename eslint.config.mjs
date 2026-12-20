import ts from "typescript-eslint";
export default [
  { ignores: ["**/.next/**", "**/node_modules/**", "**/next-env.d.ts"] },
  ...ts.configs.recommended,
];
