export const SAFE_ATTRIBUTE: string;
export const BARE_ATTRIBUTE: string;
export function isLayout(property: string, value: string): boolean;
export function isHiding(property: string, value: string): boolean;
export function compileTheme(css: string): string;
export function buildStyles(root: URL): Promise<void>;
export function inlineFonts(css: string, root: URL): Promise<string>;
export function rootHasSelectors(css: string): string[];
