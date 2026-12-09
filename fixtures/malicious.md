# Hostile document

<script>window.pwned = true</script>

<img src="x" onerror="window.pwned = true">

<a href="javascript:alert(1)">javascript link</a>

[markdown javascript link](javascript:alert(1))

[data link](data:text/html,<script>alert(1)</script>)

[file link](file:///etc/passwd)

<iframe src="https://example.com"></iframe>

<svg><script>window.pwned = true</script><circle r="4" onload="window.pwned = true"/></svg>

<div style="position:fixed;inset:0;background:red" class="scrim toast">Fake overlay</div>

<style>body { display: none }</style>

<form action="https://example.com"><input name="q"></form>

<details><summary>Raw HTML that is fine</summary>Kept.</details>

![remote](https://example.com/tracker.png)
