Option Explicit
Dim shell, fso, root, python, command
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
If Not fso.FileExists(root & "\app\desktop.py") Then
  MsgBox "Please extract the entire ZIP to a normal folder first.", 48, "Alpine Ops Studio"
  WScript.Quit 1
End If
python = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\Python\Python311\pythonw.exe"
If Not fso.FileExists(python) Then
  shell.Run Chr(34) & root & "\Start-Studio.cmd" & Chr(34), 1, False
  WScript.Quit
End If
shell.CurrentDirectory = root
command = Chr(34) & python & Chr(34) & " " & Chr(34) & root & "\app\desktop.py" & Chr(34) & " --browser --data-dir " & Chr(34) & root & "\data-studio" & Chr(34)
shell.Run command, 0, False
