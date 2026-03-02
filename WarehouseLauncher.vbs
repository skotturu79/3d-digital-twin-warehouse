Set WshShell = CreateObject("WScript.Shell")
Set objFSO = CreateObject("Scripting.FileSystemObject")

' Get the directory where this script is located
scriptDir = objFSO.GetParentFolderName(WScript.ScriptFullName)
psScript = scriptDir & "\warehouse-launcher.ps1"

' Check if PowerShell script exists
If Not objFSO.FileExists(psScript) Then
    MsgBox "Error: warehouse-launcher.ps1 not found in " & scriptDir, vbCritical, "Warehouse Launcher"
    WScript.Quit 1
End If

' Create the PowerShell command
psCommand = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & psScript & """"

' Show a brief message
WshShell.Popup "Starting Warehouse Digital Twin Launcher...", 2, "Warehouse Launcher", vbInformation

' Execute the PowerShell script
result = WshShell.Run(psCommand, 1, True)

' Show result
If result = 0 Then
    WshShell.Popup "Warehouse launcher completed successfully!", 3, "Warehouse Launcher", vbInformation
Else
    WshShell.Popup "Warehouse launcher failed with exit code: " & result, 5, "Warehouse Launcher", vbExclamation
End If