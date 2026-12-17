import { config } from '@repo/eslint-config/base';

/** @type {import("eslint").Linter.Config} */
export default [
  ...config,
  {
    // 보관 스크립트는 손으로만 돌린다. 헬퍼가 바뀌어도 막지 않도록 검사에서 뺀다.
    ignores: ['src/_archive/**'],
  },
];
