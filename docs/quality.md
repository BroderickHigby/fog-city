# Quality rules

These rules keep the game from getting worse while many people and agents change it at once. They hold for every
change and every tool. The tasks, in order, are in
[issue 531](https://github.com/BroderickHigby/fog-city/issues/531); how to record evidence is in
[issue 505](https://github.com/BroderickHigby/fog-city/issues/505).

1. **Tests first.** Write the pass or fail tests before the code, on the task's GitHub issue.
2. **Done means seen.** A task is done when it was seen working in the running game, with a picture or a film.
   Passing code tests alone is not done.
3. **Keep what is good.** The things the owner already likes are in the
   [keep list](https://github.com/BroderickHigby/fog-city/issues/529), each with a test. A change that breaks one
   does not merge.
4. **Compare before and after.** For a change to how something looks, moves or sounds, compare both at the same
   place. If the new one is not clearly better, do not ship it.
5. **No slower.** No loss of frame rate on a Mac, no new stops, and no errors in the game.
6. **Merge only when every GitHub check is green, "CI gate" included.** Wait for the checks of the last commit to
   finish; a check that has not run yet is not green. Do not weaken, skip or delete a test to get there.
7. **Check joined work.** After work from several branches is joined, drive the joined game and compare it with the
   copy before it.
8. **The owner's newest word wins** over older notes. Fun comes before realism in driving.
9. **Check the live site after a release.** If something got worse, repair it or take the change back before new work.

Pull requests say "Part of #number", never "Fixes" or "Closes": a merge must not close a task that nobody has seen
working (rule 2).
