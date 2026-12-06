Option Explicit

Dim shell, files, powerShell, launcher, command
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")

powerShell = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
launcher = files.BuildPath(files.GetParentFolderName(WScript.ScriptFullName), "manage.ps1")
command = Quote(powerShell) & " -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File " & Quote(launcher) & " Watch"

' Start PowerShell hidden and pass its exit code back to Task Scheduler.
WScript.Quit shell.Run(command, 0, True)

Function Quote(path)
    Quote = Chr(34) & path & Chr(34)
End Function
