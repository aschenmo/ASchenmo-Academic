/**
 * Storage utilities for ASchenmo Academic
 * Handles localStorage corruption issues in Tauri desktop app
 */

export interface StorageFixResult {
  success: boolean;
  message: string;
  backupCreated?: boolean;
  originalData?: any;
}

/**
 * Validates and fixes orchestrator-storage data
 */
export function validateAndFixOrchestratorStorage(): StorageFixResult {
  try {
    const data = localStorage.getItem('orchestrator-storage');
    
    // No data - this is fine
    if (!data) {
      return {
        success: true,
        message: 'No existing data (clean state)'
      };
    }

    // Try to parse and validate
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch (parseError) {
      // JSON parsing failed
      const backupName = `orchestrator-storage-corrupted-${Date.now()}`;
      localStorage.setItem(backupName, data);
      
      localStorage.removeItem('orchestrator-storage');
      localStorage.setItem('orchestrator-storage', JSON.stringify([]));
      
      return {
        success: true,
        message: 'Invalid JSON fixed - backup created',
        backupCreated: true,
        originalData: data
      };
    }

    // Check if parsed data is an array
    if (!Array.isArray(parsed)) {
      const backupName = `orchestrator-storage-invalid-${Date.now()}`;
      localStorage.setItem(backupName, data);
      
      localStorage.removeItem('orchestrator-storage');
      localStorage.setItem('orchestrator-storage', JSON.stringify([]));
      
      return {
        success: true,
        message: 'Non-array data fixed - backup created',
        backupCreated: true,
        originalData: parsed
      };
    }

    // Data is valid
    return {
      success: true,
      message: `Valid array data (${parsed.length} items)`,
      originalData: parsed
    };

  } catch (error) {
    return {
      success: false,
      message: `Storage validation failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}

/**
 * Enhanced loadSavedWorkflows function with validation
 */
export function safeLoadSavedWorkflows(): any[] {
  const result = validateAndFixOrchestratorStorage();
  
  if (!result.success) {
    console.error('Storage validation failed:', result.message);
    return [];
  }

  try {
    const data = localStorage.getItem('orchestrator-storage');
    if (!data) return [];
    
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Initialize storage with validation on app startup
 */
export function initializeStorage(): void {
  const result = validateAndFixOrchestratorStorage();
  
  if (result.backupCreated) {
    console.warn('🔧 Storage corruption detected and fixed:', result.message);
    console.log('💾 Backup created. Check localStorage for backup files.');
  } else {
    console.log('✅ Storage validation passed:', result.message);
  }
}
