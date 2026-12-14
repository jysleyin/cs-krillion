import { ImageResponse } from "next/og";
import { SpriteImage } from "@/components/art/SpriteImage";
import { BUG_SPRITES } from "@/lib/art/sprites";

// Home-screen icon (iOS fills transparency with black, so use the night sky).
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <SpriteImage sprite={BUG_SPRITES.student} cell={20} size={180} background="#0A1230" />,
    size,
  );
}
