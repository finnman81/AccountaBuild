import ExpoModulesCore
import UIKit

/// Lets JS ask iOS for time to finish work after the app leaves the screen
/// (or was launched without one). iOS grants about 30 seconds. Every task
/// ends itself when that time runs out, as Apple requires.
public class AbBackgroundTimeModule: Module {
  private var tasks: [Int: UIBackgroundTaskIdentifier] = [:]
  private var nextId: Int = 1

  public func definition() -> ModuleDefinition {
    Name("AbBackgroundTime")

    AsyncFunction("begin") { (name: String) -> Int in
      let id = self.nextId
      self.nextId += 1
      let task = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
        self?.finish(id)
      }
      if task == .invalid {
        return 0
      }
      self.tasks[id] = task
      return id
    }.runOnQueue(.main)

    AsyncFunction("end") { (id: Int) in
      self.finish(id)
    }.runOnQueue(.main)

    AsyncFunction("remaining") { () -> Double in
      let left = UIApplication.shared.backgroundTimeRemaining
      return left > 1_000_000 ? 1_000_000 : left
    }.runOnQueue(.main)
  }

  private func finish(_ id: Int) {
    guard let task = tasks.removeValue(forKey: id) else { return }
    UIApplication.shared.endBackgroundTask(task)
  }
}
