// Fix for localStorage corruption in Tauri app
// This script can be run in the developer console to clear corrupted data

console.log('=== ASchenmo Academic localStorage Fix ===');

// Check current localStorage state
const currentData = localStorage.getItem('orchestrator-storage');
console.log('Current orchestrator-storage data:', currentData);

// Test if data is valid
try {
    if (currentData) {
        const parsed = JSON.parse(currentData);
        console.log('Parsed data type:', typeof parsed);
        console.log('Is array:', Array.isArray(parsed));
        console.log('Data length:', parsed.length);
        
        if (!Array.isArray(parsed)) {
            console.warn('❌ Data is not an array! This causes the error.');
            console.log('Fixing corrupted data...');
            
            // Backup current data
            localStorage.setItem('orchestrator-storage-backup', currentData);
            console.log('✅ Backup created as orchestrator-storage-backup');
            
            // Clear corrupted data
            localStorage.removeItem('orchestrator-storage');
            console.log('✅ Corrupted data cleared');
            
            // Initialize with empty array
            localStorage.setItem('orchestrator-storage', JSON.stringify([]));
            console.log('✅ Initialized with empty array');
        } else {
            console.log('✅ Data is valid array');
        }
    } else {
        console.log('✅ No existing data (clean state)');
    }
} catch (error) {
    console.error('❌ Error parsing data:', error.message);
    console.log('Fixing corrupted data...');
    
    // Backup and clear
    if (currentData) {
        localStorage.setItem('orchestrator-storage-backup', currentData);
    }
    localStorage.removeItem('orchestrator-storage');
    localStorage.setItem('orchestrator-storage', JSON.stringify([]));
    console.log('✅ Corrupted data fixed');
}

// Verify fix
const verifyData = localStorage.getItem('orchestrator-storage');
try {
    const verifyParsed = JSON.parse(verifyData);
    console.log('🔍 Verification - Is array:', Array.isArray(verifyParsed));
    console.log('🔍 Verification - Length:', verifyParsed.length);
    console.log('✅ Fix completed successfully!');
} catch (e) {
    console.error('❌ Verification failed:', e.message);
}

console.log('=== End Fix ===');
