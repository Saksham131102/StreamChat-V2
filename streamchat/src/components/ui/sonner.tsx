import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      position="top-right"
      mobileOffset={{ top: 12, left: 12, right: 12 }}
      richColors
      closeButton
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "bg-[#0d0d0d]/95 backdrop-blur-md border border-neutral-800 text-neutral-100 shadow-2xl rounded-xl",
          title: "text-sm font-semibold",
          description: "text-xs text-neutral-300",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
