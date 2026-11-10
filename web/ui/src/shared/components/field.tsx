import { cn } from "@/shared/utils/cn";

type FieldProps = {
  className?: string;
  label: string;
  value: string;
  title?: string;
  mono?: boolean;
};

export function Field({ className, label, value, title, mono = false }: FieldProps) {
  return (
    <div className={cn("flex gap-2", className)} title={title}>
      <dt className="w-28 shrink-0 text-gray-500">{label}</dt>
      <dd className={cn("min-w-0 break-all text-gray-900", mono && "font-mono")}>
        {value}
      </dd>
    </div>
  );
}
