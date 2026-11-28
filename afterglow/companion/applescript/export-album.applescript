(*
  Afterglow — MANUAL FALLBACK: export the "Afterglow" album from Photos to a folder.

  STATUS: not yet run. Written from Photos' scripting dictionary (check yours with:
      sdef /System/Applications/Photos.app | less ).

  Use this only when the PhotoKit exporter (../photokit) cannot be built or is refused.
  Run it while you are at the Mac:

      osascript export-album.applescript                       -- album "Afterglow"
      osascript export-album.applescript "Afterglow" "/Users/you/Pictures/Afterglow Export"

  then send the folder:

      node ../afterglow-sync.mjs --dir "/Users/you/Pictures/Afterglow Export"

  Known limits (see docs/research/apple-photos-ingestion.md §5.5):
    · It exports the WHOLE album every time into a new dated sub-folder. That is safe —
      the sync script and the server recognise pictures they already have by their content
      and send nothing twice — but it uses disk space. Empty old sub-folders when you like.
    · Originals that live only in iCloud ("Optimise Mac Storage") are reported to fail or
      to make Photos hang on some macOS versions; other reports say Photos downloads them on
      demand. If items are missing, switch Photos → Settings → iCloud to "Download Originals
      to this Mac", let it finish, and run this again.
    · Photos' scripting interface is slow and has been reported to crash on large exports.
      An AppleScript command normally gives up after two minutes; this script waits up to
      two hours. If it does time out, Photos keeps exporting in the background anyway.
    · Whether a Live Photo's video is exported alongside its still is not verified.
    · The first run asks permission for the program running the script (Terminal, Script
      Editor) to control Photos. Refusing gives error -1743; allow it under
      System Settings → Privacy & Security → Automation.
    · It reads only the album you name. It does not change your library.
*)

on run argv
	set albumName to "Afterglow"
	set exportRoot to (POSIX path of (path to pictures folder)) & "Afterglow Export"
	if (count of argv) ≥ 1 then set albumName to item 1 of argv
	if (count of argv) ≥ 2 then set exportRoot to item 2 of argv

	-- A fresh, dated folder for every run, so Photos never has to decide what to overwrite.
	set stamp to do shell script "date '+%Y-%m-%d %H%M%S'"
	set exportPath to exportRoot & "/" & stamp
	do shell script "mkdir -p " & quoted form of exportPath
	set exportFolder to POSIX file exportPath as alias

	tell application "Photos"
		if not (exists album albumName) then
			error "There is no album called “" & albumName & "” in Photos. Create it and add a photograph first." number 1
		end if
		set theItems to media items of album albumName
		set itemCount to count of theItems
		if itemCount is 0 then
			return "The album “" & albumName & "” is empty. Nothing was exported."
		end if
		with timeout of 7200 seconds
			-- "using originals" asks for the original files (HEIC, MOV) rather than re-rendered JPEGs.
			export theItems to exportFolder with using originals
		end timeout
	end tell

	return "Exported " & itemCount & " item(s) from “" & albumName & "” to " & exportPath & ". Now run afterglow-sync.mjs on " & exportRoot & "."
end run
