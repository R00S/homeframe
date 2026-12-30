- **Doorbell camera on the TV (#378, #379):** a Home Assistant camera opened
  full screen or in the doorbell window no longer gives up on live video after
  one failed start. The TV tries again a few times over about a minute, and
  waits longer for the first video from a camera that has to wake up. While it
  starts it says "Starting live video…", and LIVE only shows once video is
  playing. If video never starts, it says live video isn't available, that the
  picture is the camera's last saved one, and OK tries again. Why it failed
  shows in the admin under Screens → Device health → TV check-in → Show
  recent events.
  Choosing the full-screen camera on the doorbell pop-up while the screensaver
  runs now ends the screensaver, so the camera is in front instead of behind it.
