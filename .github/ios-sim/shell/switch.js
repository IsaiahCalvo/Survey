const answer = http.get("http://127.0.0.1:4174/" + SWITCH);
if (answer.body !== "ok") throw new Error(SWITCH + ": " + answer.body);
