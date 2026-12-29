import { createFileRoute } from "@tanstack/react-router";
import { TraceApp } from "@/components/trace/trace-app";

export const Route = createFileRoute("/")({ component: TraceApp });
