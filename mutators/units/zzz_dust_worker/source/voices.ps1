$ErrorActionPreference='Stop'
$lines=@{
worker='Another job for me?|Pass the shovel.'
rebel='Rifle ready.|Through the alley.'
rpg_trooper='Where is their armour?|Taking position.'
angry_mob='All together now!|Through the streets!'
terrorist='I love a crowd!|Here I come!'
sharpshooter='Keep it quiet.|Out of sight.'
technical='Hop in!|Hold on tight!'
quad_cannon='Four barrels ready.|Watching the skies.'
scorpion='Engine running.|Kicking up dust.'
marauder='Heavy metal!|Make way!'
rocket_buggy='Fast and light!|Across the dunes!'
scud_launcher='Launcher standing by.|Moving the rig.'
bomb_truck='Special delivery.|Coming through.'
toxin_tractor='Mind the fumes.|Rolling out.'
}
$v=New-Object -ComObject SAPI.SpVoice
$i=0
foreach($key in $lines.Keys | Sort-Object){
 $id="zzz_dust_$key"
 $j=0
 foreach($event in 'select','ok'){
  $file=Join-Path $PSScriptRoot "../../$id/sounds/${id}_$event.wav"
  $stream=New-Object -ComObject SAPI.SpFileStream
  $stream.Format.Type=22
  $stream.Open([IO.Path]::GetFullPath($file),3,$false)
  $v.AudioOutputStream=$stream
  $v.Rate=($i%4)-1
  $pitch=($i*5%13)-6
  $phrase=$lines[$key].Split('|')[$j]
  [void]$v.Speak("<pitch absmiddle='$pitch'>$phrase</pitch>",8)
  $stream.Close()
  $j++
 }
 $i++
}
