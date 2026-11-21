import { cn } from "@/shared/utils/cn";

export const surface = {
  page: "bg-gray-50 text-gray-900",
  panel: "border border-gray-200 bg-white rounded-lg shadow-sm",
  popup: cn(
    "border border-gray-200 bg-white/95 backdrop-blur-md",
    "rounded-lg shadow-md",
  ),
  control: cn(
    "rounded-md border border-gray-200 bg-white px-3 py-1.5",
    "text-[13px] font-medium text-gray-700 transition-colors duration-150",
    "hover:border-gray-300 hover:bg-gray-50",
    "focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20",
    "active:bg-gray-100",
    "disabled:cursor-not-allowed disabled:opacity-50",
    "data-[state=open]:border-blue-200 data-[state=open]:bg-blue-50",
    "data-[state=open]:text-blue-700",
  ),
  badge: cn(
    "inline-flex items-center gap-1 rounded-md border border-gray-200",
    "bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600",
  ),
  input: cn(
    "w-full rounded-md border border-gray-200 bg-white px-3 py-1.5 text-[13px]",
    "placeholder:text-gray-400",
    "focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20",
  ),
} as const;
