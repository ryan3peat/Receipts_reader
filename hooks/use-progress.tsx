import { generateUUID } from "@/lib/utils"
import { useEffect, useState } from "react"

interface Progress {
  id: string
  current: number
  total: number
  type: string
  data: any
  createdAt: string
}

interface UseProgressOptions {
  onSuccess?: (progress: Progress) => void
  onError?: (error: Error) => void
}

export function useProgress(options: UseProgressOptions = {}) {
  const [isLoading, setIsLoading] = useState(false)
  const [eventSource, setEventSource] = useState<EventSource | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (eventSource) {
        eventSource.close()
      }
    }
  }, [eventSource])

  const stopProgress = () => {
    if (eventSource) {
      eventSource.close()
      setEventSource(null)
    }
    setIsLoading(false)
  }

  const startProgress = async (type: string) => {
    setIsLoading(true)
    setProgress(null)

    // Close any existing connection
    if (eventSource) {
      eventSource.close()
    }

    try {
      const progressId = generateUUID()
      const source = new EventSource(`/api/progress/${progressId}?type=${type}`)
      setEventSource(source)

      source.onmessage = (event) => {
        try {
          const next = JSON.parse(event.data)
          setProgress(next)
          options.onSuccess?.(next)

          if (next.current === next.total && next.total > 0) {
            source.close()
            setEventSource(null)
            setIsLoading(false)
          }
        } catch (error) {
          console.error("Failed to parse progress data:", error)
          source.close()
          setEventSource(null)
          setIsLoading(false)
        }
      }

      // SSE often errors when the tab sleeps or the stream ends; do not treat that as a hard failure mid-export.
      source.onerror = () => {
        source.close()
        setEventSource(null)
      }

      return progressId
    } catch (error) {
      setIsLoading(false)
      const err = error instanceof Error ? error : new Error("Failed to start progress")
      console.error("Failed to start progress:", err)
      options.onError?.(err)
      return null
    }
  }

  return {
    isLoading,
    startProgress,
    stopProgress,
    progress,
  }
}
