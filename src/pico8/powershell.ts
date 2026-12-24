import * as path from 'path';

// libuv looks for a program named without a folder in the working folder before PATH (search_path in its process.c), so
// PowerShell is named by its own path.
export const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
