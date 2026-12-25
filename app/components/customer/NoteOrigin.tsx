"use client";

import { useEffect } from "react";
import { noteOrigin } from "@/lib/origin";

export default function NoteOrigin() {
  useEffect(() => { if (!/^\/(admin|nurse|login)/.test(window.location.pathname)) noteOrigin(); }, []);
  return null;
}
