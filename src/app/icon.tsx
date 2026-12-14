import { ImageResponse } from "next/og";
import { SpriteImage } from "@/components/art/SpriteImage";
import { BUG_SPRITES } from "@/lib/art/sprites";

// Browser tab icon: the Student-tier ant, 4 image pixels per art pixel.
// Transparent background so it sits on light and dark tabs alike.
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(<SpriteImage sprite={BUG_SPRITES.student} cell={4} size={32} />, size);
}
