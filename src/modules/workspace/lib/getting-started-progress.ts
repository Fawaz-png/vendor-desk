export function getStorefrontSharedKey(workspaceId: string): string {
    return `vendordesk:getting-started:${workspaceId}:storefront-shared`;
}

export function markStorefrontShared(workspaceId: string): void {
    try {
        window.localStorage.setItem(getStorefrontSharedKey(workspaceId), "true");
        window.dispatchEvent(new Event("vendordesk-guide-preferences"));
    } catch (error) {
        console.warn("[getting-started] Could not save storefront progress:", error);
    }
}
