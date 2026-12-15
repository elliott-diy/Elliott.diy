type EventData = Record<string, string | number | boolean>

export function track(event: string, data: EventData = {}) {
    try {
        const umami = (window as Window & {
            umami?: {
                track: (event: string, data: EventData) => unknown
            }
        }).umami

        if (umami) {
            void Promise.resolve(umami.track(event, data)).catch(() => {})
        }
    } catch {
        // Analytics must never interrupt functionality.
    }
}
