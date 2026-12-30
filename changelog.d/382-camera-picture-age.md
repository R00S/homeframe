- **How old the camera's picture is (#382):** when a Home Assistant camera's
  live video won't start on the TV, the line under "Live video isn't available"
  now says how old the picture is, like "This is the camera's last saved
  picture, from 2 hours ago." The server sends the time with each picture: the
  time the camera says it took it, if it says, or else when the server got it
  from Home Assistant. Older TV apps get the picture just as before.
