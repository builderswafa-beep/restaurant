"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyLink({ url }: { url: string }) {
  return (
    <Button
      variant="outline"
      onClick={() =>
        navigator.clipboard.writeText(url).then(
          () => toast.success("Link copied."),
          () => toast.error("Couldn't copy. Select the link and copy it yourself."),
        )
      }
    >
      <Copy /> Copy link
    </Button>
  );
}
