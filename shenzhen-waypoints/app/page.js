"use client";

import { useEffect, useRef } from "react";
import { BODY_HTML } from "./markup";
import { initApp } from "./appLogic";

export default function Page() {
  const rootRef = useRef(null);

  useEffect(() => {
    if (!rootRef.current) return;
    rootRef.current.innerHTML = BODY_HTML;
    initApp();
  }, []);

  return <div ref={rootRef} />;
}
