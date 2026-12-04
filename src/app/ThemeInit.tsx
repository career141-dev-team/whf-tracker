"use client";

import { useEffect } from "react";

export function ThemeInit() {
  useEffect(() => {
    try {
      let theme = localStorage.getItem("wfh-theme");
      if (!theme) {
        theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      }
      document.documentElement.dataset.theme = theme;
    } catch {
      document.documentElement.dataset.theme = "light";
    }
  }, []);

  return null;
}
