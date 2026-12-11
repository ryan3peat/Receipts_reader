import { Loader2 } from "lucide-react"

export default function ReconciliationsLoading() {
  return (
    <div className="flex h-full min-h-[40vh] w-full items-center justify-center">
      <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
    </div>
  )
}
