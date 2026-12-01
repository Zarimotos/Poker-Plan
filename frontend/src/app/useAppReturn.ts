import { useLayoutEffect, useRef } from "react";
import type { MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";

export function useAppReturn(fallback: string) {
  const { key, state } = useLocation();
  const navigate = useNavigate();
  const currentKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    currentKey.current = key;
    return () => {
      currentKey.current = null;
    };
  }, [key]);
  // Only a link that pushed this entry supplies the previous app location.
  const canGoBack = state?.appReturnTo === fallback;

  return {
    go() {
      if (currentKey.current !== key) return;
      if (canGoBack) return navigate(-1);
      return navigate(fallback, { replace: true });
    },
    linkProps: {
      to: fallback,
      replace: true,
      onClick(event: MouseEvent<HTMLAnchorElement>) {
        if (
          !canGoBack ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        void navigate(-1);
      },
    },
  };
}
