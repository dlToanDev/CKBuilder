import { Braces, Fingerprint, Ruler, Type, type LucideIcon } from "lucide-react";
import type { ApiId } from "../services/api";

export const API_ICONS: Record<ApiId, LucideIcon> = {
  "text-analytics": Type,
  "json-formatter": Braces,
  "sha256-hash": Fingerprint,
  "unit-converter": Ruler,
};
