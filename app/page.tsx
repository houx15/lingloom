"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/store";

export default function Root() {
  const onboarded = useApp((s) => s.onboarded);
  const router = useRouter();
  useEffect(() => {
    router.replace(onboarded ? "/today" : "/onboarding");
  }, [onboarded, router]);
  return null;
}
