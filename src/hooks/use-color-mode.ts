import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/**
 * The colour mode for the markdown editor, which takes it as an attribute.
 * The theme is only known in the browser, so the server's answer is "light"
 * and the real one follows on hydration.
 */
export function useColorMode(): "light" | "dark" {
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  return mounted && resolvedTheme === "dark" ? "dark" : "light";
}
