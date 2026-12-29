/** Remove quotes that some .env files keep around a value. */
const clean = (value: string | undefined) => value?.replace(/^['"](.*)['"]$/, "$1") || undefined;

/** Both are optional: without them the app runs and sends no usage data. */
export const config = {
  // @ts-ignore import.meta is filled in by Vite
  posthogKey: clean(import.meta.env.VITE_PUBLIC_POSTHOG_KEY),
  // @ts-ignore
  posthogHost: clean(import.meta.env.VITE_PUBLIC_POSTHOG_HOST),
} as const;
