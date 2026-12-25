"use client";

import { createContext, useContext } from "react";

/** เปิดรูปย่อในฟีด (FEED_FIRST_SCREEN=1) — ไม่มีตัวครอบ = ปิด */
export const FeedThumbsContext = createContext(false);
export const useFeedThumbs = () => useContext(FeedThumbsContext);
