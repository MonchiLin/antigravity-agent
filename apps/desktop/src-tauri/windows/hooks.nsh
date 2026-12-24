; Added to Tauri's installer for Windows.

; Tauri deletes the application data with RMDir /r, which goes through links to folders and
; empties what they lead to. Accounts that use the user's SSH keys have such a link to the
; real .ssh folder. rd removes a link and leaves alone what it leads to.
!macro DeleteWithoutLinks folder
  ${If} ${FileExists} "${folder}\*.*"
    nsExec::Exec `"$SYSDIR\cmd.exe" /d /c rd /s /q "\\?\${folder}"`
    Pop $0
    ${If} ${FileExists} "${folder}\*.*"
      ; Something is in use. Links may be left, so Tauri's own way must not follow.
      StrCpy $DeleteAppDataCheckboxState 0
    ${EndIf}
  ${EndIf}
!macroend

; Runs before Tauri has looked whether the app is open, so that comes first here.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    !insertmacro DeleteWithoutLinks "$APPDATA\${BUNDLEID}"
    !insertmacro DeleteWithoutLinks "$LOCALAPPDATA\${BUNDLEID}"
  ${EndIf}
!macroend
