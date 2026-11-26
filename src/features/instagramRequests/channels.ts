import type * as React from "react";

import { Globe } from "@/components/icons/appIcons";
import { InstagramIcon } from "@/components/icons/InstagramIcon";

import type { RequestChannel } from "./rules";

/**
 * Запобіжник до підключення Meta: усе, що стосується лише Instagram (вкладка
 * «Інше», автовідповідь, тестові кнопки, фільтр каналу), видно тільки з ним.
 */
export const INSTAGRAM_CHANNEL_LIVE = false;

export const CHANNELS: Record<RequestChannel, { label: string; Icon: React.ComponentType<{ className?: string }> }> = {
  instagram: { label: "Instagram", Icon: InstagramIcon },
  website: { label: "Сайт", Icon: Globe },
};

export type ChannelFilter = "all" | RequestChannel;
