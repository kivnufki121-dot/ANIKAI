$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$exe=$env:ANIKAI_SETUP_EXE
$defaultParent=Join-Path $env:LOCALAPPDATA 'ANIKAI-Direct'
$previousParent=$env:ANIKAI_SETUP_PREVIOUS_PARENT
if(-not $previousParent){$previousParent=$defaultParent}
$root=[IO.Path]::Combine($previousParent,'7.0.0-beta.2') 
$form=New-Object Windows.Forms.Form
$form.Text='ANIKAI 7.0 Beta 2'
$form.Size=New-Object Drawing.Size(720,630)
$form.StartPosition='CenterScreen'
$form.MinimumSize=$form.Size
$heading=New-Object Windows.Forms.Label
$heading.Text='ANIKAI Desktop | Установка';$heading.Font=New-Object Drawing.Font('Segoe UI',18,[Drawing.FontStyle]::Bold);$heading.SetBounds(18,15,670,40);$form.Controls.Add($heading)
$description=New-Object Windows.Forms.Label
$description.Text='Для установки и восстановления нужен интернет. Перед восстановлением и экспортом Portable закройте ANIKAI. Медиатека сохраняется.';$description.SetBounds(20,65,660,45);$form.Controls.Add($description)
$pathLabel=New-Object Windows.Forms.Label
$pathLabel.Text='Папка для установки ANIKAI (можно выбрать другой диск):';$pathLabel.SetBounds(20,110,660,22);$form.Controls.Add($pathLabel)
$folder=New-Object Windows.Forms.TextBox
$folder.Text=$previousParent;$folder.SetBounds(20,136,545,26);$folder.Anchor='Top,Left,Right';$form.Controls.Add($folder)
$browse=New-Object Windows.Forms.Button
$browse.Text='Обзор...';$browse.SetBounds(575,134,105,28);$browse.Anchor='Top,Right';$form.Controls.Add($browse)
$finalPath=New-Object Windows.Forms.Label
$finalPath.AutoEllipsis=$true;$finalPath.SetBounds(20,168,660,24);$finalPath.Anchor='Top,Left,Right';$form.Controls.Add($finalPath)
function Update-PathLabel {try{$finalPath.Text='Итоговая папка: '+([IO.Path]::Combine($folder.Text,'7.0.0-beta.2'))}catch{$finalPath.Text='Укажите папку установки'}}
$folder.Add_TextChanged({Update-PathLabel});Update-PathLabel
$browse.Add_Click({$picker=New-Object Windows.Forms.FolderBrowserDialog;$picker.Description='Выберите диск или папку для установки ANIKAI';$picker.ShowNewFolderButton=$true;if(Test-Path -LiteralPath $folder.Text -PathType Container){$picker.SelectedPath=$folder.Text};if($picker.ShowDialog($form) -eq 'OK'){$folder.Text=$picker.SelectedPath};$picker.Dispose()})
$log=New-Object Windows.Forms.TextBox
$log.Multiline=$true;$log.ReadOnly=$true;$log.ScrollBars='Vertical';$log.SetBounds(20,245,660,245);$log.Anchor='Top,Bottom,Left,Right';$form.Controls.Add($log)
$progress=New-Object Windows.Forms.ProgressBar
$progress.SetBounds(20,500,660,18);$progress.Anchor='Bottom,Left,Right';$form.Controls.Add($progress)
$shortcut=New-Object Windows.Forms.CheckBox
$shortcut.Text='Создать / обновить ярлыки ANIKAI';$shortcut.Checked=$true;$shortcut.SetBounds(20,530,340,26);$shortcut.Anchor='Bottom,Left';$form.Controls.Add($shortcut)
$buttons=@();$x=20
foreach($name in @('Установить','Восстановить','Открыть ANIKAI','Экспорт Portable')){$b=New-Object Windows.Forms.Button;$b.Text=$name;$b.SetBounds($x,200,155,30);$form.Controls.Add($b);$buttons+= $b;$x+=165}
$script:worker=$null;$script:mode='';$script:files=$null
function Create-Shortcuts {
 $ws=New-Object -ComObject WScript.Shell
 $target=Join-Path $root 'runtime\electron.exe'
 foreach($base in @([Environment]::GetFolderPath('DesktopDirectory'),[Environment]::GetFolderPath('Programs'))){
  if(-not $base){continue};$file=Join-Path $base 'ANIKAI.lnk'
  if(Test-Path -LiteralPath $file){$old=$ws.CreateShortcut($file);$own=$defaultParent.TrimEnd('\')+'\';$previousTarget=[IO.Path]::Combine($previousParent,'7.0.0-beta.2\runtime\electron.exe');if(-not $old.TargetPath.StartsWith($own,[StringComparison]::OrdinalIgnoreCase) -and -not [string]::Equals($old.TargetPath,$previousTarget,[StringComparison]::OrdinalIgnoreCase) -and -not [string]::Equals($old.TargetPath,$target,[StringComparison]::OrdinalIgnoreCase)){ $log.AppendText("`r`nЯрлык уже используется другой программой: $file");continue}}
  $link=$ws.CreateShortcut($file);$link.TargetPath=$target;$link.Arguments='"'+(Join-Path $root 'app')+'"';$link.WorkingDirectory=Join-Path $root 'runtime';$link.IconLocation=(Join-Path $root 'app\assets\icon.ico')+',0';$link.Save()
 }
}
function Start-Worker([string]$mode){
 if($script:worker){return}
 $chosen=$folder.Text.Trim()
 if($chosen -notmatch '^[A-Za-z]:[\\/]'){[void][Windows.Forms.MessageBox]::Show('Выберите полный путь на локальном диске, например D:\Games\ANIKAI.','ANIKAI');return}
 try{$script:root=[IO.Path]::Combine($chosen,'7.0.0-beta.2')}catch{$log.Text=$_.Exception.Message;return}
 $env:ANIKAI_INSTALL_PARENT=$chosen
 $script:mode=$mode;$script:files=Join-Path ([IO.Path]::GetTempPath()) ('anikai-setup-'+[Guid]::NewGuid().ToString('N'));[void][IO.Directory]::CreateDirectory($script:files)
 try{$script:worker=Start-Process -FilePath $exe -ArgumentList ('--'+$mode+'-worker') -RedirectStandardOutput (Join-Path $script:files 'out.txt') -RedirectStandardError (Join-Path $script:files 'err.txt') -PassThru -WindowStyle Hidden;foreach($b in $buttons){$b.Enabled=$false};$folder.Enabled=$false;$browse.Enabled=$false;$shortcut.Enabled=$false;$progress.Style='Marquee';$log.Text='Выполняется операция...'}catch{$log.Text=$_.Exception.Message;$script:worker=$null}
}
$timer=New-Object Windows.Forms.Timer;$timer.Interval=500
$timer.Add_Tick({if(-not $script:worker){return};try{$out=Join-Path $script:files 'out.txt';$err=Join-Path $script:files 'err.txt';$text='';if(Test-Path -LiteralPath $out){$text+=Get-Content -LiteralPath $out -Encoding UTF8 -Raw -ErrorAction SilentlyContinue};if(Test-Path -LiteralPath $err){$text+=Get-Content -LiteralPath $err -Encoding UTF8 -Raw -ErrorAction SilentlyContinue};if($text){$log.Text=$text;$log.SelectionStart=$log.TextLength;$log.ScrollToCaret()};if($script:worker.HasExited){$script:worker.WaitForExit();$code=$script:worker.ExitCode;$script:worker.Dispose();$script:worker=$null;$progress.Style='Blocks';$progress.Value=0;foreach($b in $buttons){$b.Enabled=$true};$folder.Enabled=$true;$browse.Enabled=$true;$shortcut.Enabled=$true;if($code -eq 0){$log.AppendText("`r`nОперация завершена.");if(($script:mode -eq 'install' -or $script:mode -eq 'repair') -and (Test-Path (Join-Path $root 'smoke-failed.txt'))){$log.AppendText("`r`nВнимание: автоматическая проверка запуска не пройдена. Ярлыки не созданы.")};if(($script:mode -eq 'install' -or $script:mode -eq 'repair') -and $shortcut.Checked -and -not (Test-Path (Join-Path $root 'smoke-failed.txt'))){try{Create-Shortcuts}catch{$log.AppendText("`r`nОшибка ярлыка: "+$_.Exception.Message)}};if($script:mode -eq 'install' -or $script:mode -eq 'repair'){$script:previousParent=$env:ANIKAI_INSTALL_PARENT}}else{$log.AppendText("`r`nОшибка (код $code). Журнал: "+(Join-Path $env:LOCALAPPDATA 'ANIKAI-Direct\install.log'))};Remove-Item -LiteralPath $script:files -Recurse -Force -ErrorAction SilentlyContinue}}catch{$log.AppendText("`r`n"+$_.Exception.Message)}})
$buttons[0].Add_Click({Start-Worker 'install'})
$buttons[1].Add_Click({if([Windows.Forms.MessageBox]::Show('Закройте ANIKAI. Загрузить компоненты заново и сохранить предыдущую установку в резервной папке?','Восстановление','YesNo','Question') -eq 'Yes'){Start-Worker 'repair'}})
$buttons[2].Add_Click({if(Test-Path -LiteralPath (Join-Path ([IO.Path]::Combine($folder.Text,'7.0.0-beta.2')) 'smoke-failed.txt')){if([Windows.Forms.MessageBox]::Show('Автоматическая проверка запуска не пройдена. Открыть приложение для ручной диагностики?','ANIKAI','YesNo','Warning') -ne 'Yes'){return}};Start-Worker 'launch'})
$buttons[3].Add_Click({$picker=New-Object Windows.Forms.FolderBrowserDialog;$picker.Description='Выберите папку для новой папки ANIKAI-Portable-7.0-Beta2';if($picker.ShowDialog() -eq 'OK'){$env:ANIKAI_PORTABLE_PARENT=$picker.SelectedPath;Start-Worker 'portable'};$picker.Dispose()})
$form.Add_FormClosing({param($sender,$event);if($script:worker){$event.Cancel=$true;[void][Windows.Forms.MessageBox]::Show('Операция ещё выполняется. Закройте окно после её завершения.','ANIKAI')}})
$timer.Start();[void]$form.ShowDialog();$timer.Stop();$timer.Dispose();$form.Dispose()
