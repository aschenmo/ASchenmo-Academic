/**
 * Semaphore for concurrency control
 * Limits the number of concurrent operations
 */

export class Semaphore {
    private permits: number;
    private queue: Array<() => void> = [];

    constructor(permits: number) {
        this.permits = permits;
    }

    async acquire(): Promise<void> {
        if (this.permits > 0) {
            this.permits--;
            return Promise.resolve();
        }

        return new Promise<void>((resolve) => {
            this.queue.push(resolve);
        });
    }

    release(): void {
        this.permits++;
        const resolve = this.queue.shift();
        if (resolve) {
            this.permits--;
            resolve();
        }
    }

    get available(): number {
        return this.permits;
    }

    get waiting(): number {
        return this.queue.length;
    }
}
