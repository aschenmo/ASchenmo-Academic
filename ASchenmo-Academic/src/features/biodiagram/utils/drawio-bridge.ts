/**
 * drawio-bridge.ts — Draw.io postMessage communication bridge.
 *
 * Handles bidirectional communication with the embedded Draw.io iframe
 * using the official postMessage protocol:
 *   https://www.drawio.com/doc/faq/embed-mode
 *
 * Actions (host → iframe):
 *   - load:   Load XML into the editor
 *   - export: Request exported content (SVG, PNG, XML)
 *   - import: Import XML without replacing
 *
 * Events (iframe → host):
 *   - init:      Editor ready
 *   - save:      User pressed Ctrl+S or save button  
 *   - export:    Response to export action
 *   - autosave:  Periodic autosave with current XML
 *   - exit:      User pressed exit
 */

export interface DrawioMessage {
    event?: string;
    action?: string;
    xml?: string;
    data?: string;
    format?: string;
    exit?: boolean;
    modified?: boolean;
    [key: string]: unknown;
}

export type DrawioEventType = 'init' | 'save' | 'export' | 'autosave' | 'exit' | 'configure';

export interface DrawioEventHandler {
    onInit?: () => void;
    onSave?: (xml: string) => void;
    onExport?: (data: string, format: string) => void;
    onAutoSave?: (xml: string) => void;
    onExit?: () => void;
}

/**
 * Creates a Draw.io postMessage bridge for bidirectional communication.
 */
export function createDrawioBridge(
    iframeRef: React.RefObject<HTMLIFrameElement | null>,
    handlers: DrawioEventHandler
) {
    /** Send a postMessage action to the Draw.io iframe */
    function send(msg: DrawioMessage): boolean {
        const win = iframeRef.current?.contentWindow;
        if (!win) {
            console.warn('[DrawioBridge] No iframe contentWindow available');
            return false;
        }
        win.postMessage(JSON.stringify(msg), '*');
        return true;
    }

    /** Load XML into the editor (replaces current diagram) */
    function loadXml(xml: string) {
        return send({ action: 'load', xml, autosave: 1 });
    }

    /** Import XML (appends to current diagram) */
    function importXml(xml: string) {
        return send({ action: 'import', xml });
    }

    /** Request export in specified format */
    function requestExport(format: 'xml' | 'svg' | 'png' | 'pdf' = 'xml') {
        return send({ action: 'export', format });
    }

    /** Handle incoming messages from the Draw.io iframe */
    function handleMessage(event: MessageEvent) {
        let data: DrawioMessage;
        try {
            data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        } catch {
            return; // Not a Draw.io message
        }

        if (!data.event) return;

        switch (data.event) {
            case 'init':
                console.info('[DrawioBridge] Editor initialized');
                handlers.onInit?.();
                break;

            case 'save':
                console.info('[DrawioBridge] Save event received');
                if (data.xml) {
                    handlers.onSave?.(data.xml);
                } else {
                    // If no XML in save event, request export to get it
                    requestExport('xml');
                }
                break;

            case 'export':
                console.info('[DrawioBridge] Export received, format:', data.format);
                if (data.data) {
                    handlers.onExport?.(data.data, data.format || 'xml');
                } else if (data.xml) {
                    handlers.onExport?.(data.xml, 'xml');
                }
                break;

            case 'autosave':
                if (data.xml) {
                    handlers.onAutoSave?.(data.xml);
                }
                break;

            case 'exit':
                console.info('[DrawioBridge] Exit event');
                handlers.onExit?.();
                break;

            case 'configure':
                // Respond with editor configuration
                send({
                    action: 'configure',
                    config: {
                        defaultFonts: ['Arial', 'Helvetica', 'Times New Roman'],
                    },
                } as any);
                break;

            default:
                // Other events are logged in debug mode
                console.debug('[DrawioBridge] Unhandled event:', data.event);
        }
    }

    return {
        send,
        loadXml,
        importXml,
        requestExport,
        handleMessage,
    };
}

export type DrawioBridge = ReturnType<typeof createDrawioBridge>;
