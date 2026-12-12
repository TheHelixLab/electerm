!include MUI2.nsh
!include nsDialogs.nsh
!include UAC.nsh

!define PM2_MARKER "electerm-ezpm2gui.enabled"

!ifndef BUILD_UNINSTALLER
!macro Pm2Text result english chinese
  ${If} $LANGUAGE == 2052
    StrCpy ${result} "${chinese}"
  ${Else}
    StrCpy ${result} "${english}"
  ${EndIf}
!macroend

Var Pm2Checkbox
Var Pm2Selected
Var Pm2Status
Var Pm2Directory
Var Pm2AlreadyInstalled

!macro customInit
  StrCpy $Pm2Selected ${BST_UNCHECKED}
  ${If} ${FileExists} "$INSTDIR\${PM2_MARKER}"
    StrCpy $Pm2Selected ${BST_CHECKED}
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom Pm2Page Pm2PageLeave
  Page custom Pm2ReadyPage Pm2ReadyLeave
!macroend

!macro customHeader
Function Pm2Page
  ${If} $Pm2Directory != $INSTDIR
    StrCpy $Pm2Directory $INSTDIR
    StrCpy $Pm2Selected ${BST_UNCHECKED}
    ${If} ${FileExists} "$INSTDIR\${PM2_MARKER}"
      StrCpy $Pm2Selected ${BST_CHECKED}
    ${EndIf}
  ${EndIf}
  !insertmacro Pm2Text $1 "Optional workspace" "可选板块"
  !insertmacro Pm2Text $2 "Choose whether to enable ezpm2gui in electerm." "选择是否在 electerm 中启用 ezpm2gui。"
  !insertmacro MUI_HEADER_TEXT "$1" "$2"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  !insertmacro Pm2Text $R0 "Enable ezpm2gui (requires Node.js and npm)" "启用 ezpm2gui（需要 Node.js 和 npm）"
  ${NSD_CreateCheckbox} 0u 10u 100% 18u "$R0"
  Pop $Pm2Checkbox
  ${NSD_SetState} $Pm2Checkbox $Pm2Selected
  !insertmacro Pm2Text $R0 "Setup checks for global PM2 in your Windows account. If PM2 is missing, Setup downloads it with npm." "安装程序会检查当前 Windows 用户是否已全局安装 PM2，缺少时才通过 npm 下载。"
  ${NSD_CreateLabel} 0u 38u 95% 48u "$R0"
  Pop $Pm2Status
  nsDialogs::Show
FunctionEnd

Function Pm2RunForUser
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "/oname=pm2-setup.ps1" "${PROJECT_DIR}\src\build\pm2-setup.ps1"
  StrCpy $8 "390000"
  ${If} $7 == "Check"
    StrCpy $8 "20000"
  ${EndIf}
  nsExec::ExecToStack /TIMEOUT=$8 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\pm2-setup.ps1" -Mode $7'
  Pop $1
  Pop $2
FunctionEnd

Function Pm2PageLeave
  ${NSD_GetState} $Pm2Checkbox $Pm2Selected
  StrCpy $Pm2AlreadyInstalled "0"
  ${If} $Pm2Selected != ${BST_CHECKED}
    Return
  ${EndIf}
  StrCpy $7 "Check"
  Call Pm2RunPhase
FunctionEnd

Function Pm2ReadyPage
  !insertmacro Pm2Text $1 "Ready to install" "准备安装"
  !insertmacro Pm2Text $2 "Click Install to begin." "点击「安装」开始。"
  !insertmacro MUI_HEADER_TEXT "$1" "$2"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  !insertmacro Pm2Text $R0 "Setup will install electerm into:" "electerm 将安装到："
  ${NSD_CreateLabel} 0u 10u 95% 36u "$R0$\r$\n$INSTDIR"
  Pop $0
  !insertmacro Pm2Text $R0 "Node.js and npm are available. Setup will now install PM2 before electerm." "Node.js 和 npm 检查通过。安装时会先安装 PM2，再安装 electerm。"
  ${If} $Pm2Selected != ${BST_CHECKED}
    StrCpy $R0 ""
  ${ElseIf} $Pm2AlreadyInstalled == "1"
    !insertmacro Pm2Text $R0 "PM2 is already installed. Setup will reuse it for ezpm2gui." "已检测到 PM2，将直接用于 ezpm2gui。"
  ${EndIf}
  ${NSD_CreateLabel} 0u 58u 95% 50u "$R0"
  Pop $Pm2Status
  nsDialogs::Show
FunctionEnd

Function Pm2ReadyLeave
  ${If} $Pm2Selected == ${BST_CHECKED}
    StrCpy $7 "Install"
    Call Pm2RunPhase
  ${EndIf}
FunctionEnd

Function Pm2RunPhase
  StrCpy $1 "error"
  StrCpy $2 ""
  ${If} $7 == "Check"
    !insertmacro Pm2Text $R0 "Checking Node.js, npm and PM2…" "正在检查 Node.js、npm 和 PM2…"
  ${ElseIf} $Pm2AlreadyInstalled == "1"
    !insertmacro Pm2Text $R0 "Verifying the existing PM2 installation…" "正在确认已有的 PM2 安装…"
  ${Else}
    !insertmacro Pm2Text $R0 "Installing PM2. This may take a few minutes." "正在安装 PM2，可能需要几分钟。"
  ${EndIf}
  ${NSD_SetText} $Pm2Status "$R0"
  System::Call 'user32::UpdateWindow(p $Pm2Status)'
  ${If} ${UAC_IsInnerInstance}
    !insertmacro UAC_AsUser_Call Function Pm2RunForUser ${UAC_SYNCREGISTERS}
  ${Else}
    !insertmacro UAC_GetIntegrityLevel $0
    ${If} $0 >= 12288
      # TokenElevationTypeDefault has no linked token, including the built-in
      # Administrator account with Admin Approval Mode disabled.
      StrCpy $5 0
      System::Call 'advapi32::OpenProcessToken(p -1, i 8, *p .r3)i.r4'
      ${If} $4 != 0
        System::Call 'advapi32::GetTokenInformation(p r3, i 18, *i .r5, i 4, *i .r6)i.r4'
        System::Call 'kernel32::CloseHandle(p r3)'
      ${EndIf}
    ${EndIf}
    ${If} $0 >= 12288
    ${AndIf} $5 != 1
      !insertmacro Pm2Text $R0 "Setup will install PM2 globally with npm for your Windows account. An internet connection is required." "安装程序会为当前 Windows 用户通过 npm 全局安装 PM2，需要网络连接。"
      ${NSD_SetText} $Pm2Status "$R0"
      !insertmacro Pm2Text $R0 "Open this installer normally to install PM2 for your Windows account. To install electerm without ezpm2gui, clear the checkbox." "请以普通方式打开安装程序，为当前 Windows 用户安装 PM2。也可以取消勾选 ezpm2gui 后继续。"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$R0"
      Abort
    ${EndIf}
    Call Pm2RunForUser
  ${EndIf}
  !insertmacro Pm2Text $R0 "Setup checks for global PM2 in your Windows account. If PM2 is missing, Setup downloads it with npm." "安装程序会检查当前 Windows 用户是否已全局安装 PM2，缺少时才通过 npm 下载。"
  ${NSD_SetText} $Pm2Status "$R0"
  ${If} $7 == "Check"
  ${AndIf} $1 == "20"
    StrCpy $Pm2AlreadyInstalled "1"
  ${ElseIf} $1 == "10"
    !insertmacro Pm2Text $R0 "ezpm2gui requires Node.js and npm. Install Node.js with npm and reopen this installer, or uncheck ezpm2gui to continue." "ezpm2gui 需要可用的 Node.js 和 npm。请安装 Node.js（含 npm），重新打开安装程序，或取消勾选 ezpm2gui 后继续。"
    MessageBox MB_OK|MB_ICONEXCLAMATION "$R0"
    Abort
  ${ElseIf} $1 != "0"
    ${If} $7 == "Check"
      !insertmacro Pm2Text $R0 "The Node.js and npm check could not finish. Try again or uncheck ezpm2gui.$\r$\n$2" "未能完成 Node.js 和 npm 检查。请重试，或取消勾选 ezpm2gui。$\r$\n$2"
    ${Else}
      !insertmacro Pm2Text $R0 "PM2 installation failed. Try again or go back and uncheck ezpm2gui.$\r$\n$2" "PM2 安装失败。请重试，或返回取消勾选 ezpm2gui。$\r$\n$2"
    ${EndIf}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$R0"
    Abort
  ${EndIf}
FunctionEnd

!macroend

!macro customInstall
  ${If} $Pm2Selected == ${BST_CHECKED}
    ClearErrors
    FileOpen $0 "$INSTDIR\${PM2_MARKER}" w
    ${If} ${Errors}
      Abort
    ${EndIf}
    FileClose $0
  ${Else}
    Delete "$INSTDIR\${PM2_MARKER}"
  ${EndIf}
  # An explicit ICO changes the shell cache key even for a retained shortcut.
  ${If} ${FileExists} "$newDesktopLink"
    SetOutPath "$INSTDIR\resources"
    File "/oname=terminal-explorer-desktop.ico" "${PROJECT_DIR}\src\build\terminal-explorer.ico"
    SetOutPath "$PLUGINSDIR"
    File "/oname=update-desktop-icon.ps1" "${PROJECT_DIR}\src\build\update-desktop-icon.ps1"
    nsExec::ExecToLog /TIMEOUT=15000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\update-desktop-icon.ps1" -ShortcutPath "$newDesktopLink" -AppPath "$appExe" -IconPath "$INSTDIR\resources\terminal-explorer-desktop.ico"'
    Pop $0
    SetOutPath "$INSTDIR"
    System::Call 'shell32::SHChangeNotify(i 0x2000, i 5, w "$newDesktopLink", p 0)'
  ${EndIf}
!macroend
!endif

!macro customUnInstall
  Delete "$INSTDIR\${PM2_MARKER}"
!macroend
