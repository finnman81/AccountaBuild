Pod::Spec.new do |s|
  s.name           = 'AbBackgroundTime'
  s.version        = '1.0.0'
  s.summary        = 'Asks iOS for time to finish a background sync'
  s.description    = 'Wraps UIApplication.beginBackgroundTask so a HealthKit wake can finish its sync.'
  s.author         = 'AccountaBuild'
  s.homepage       = 'https://app.munitor.ai'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,mm,swift,hpp,cpp}'
end
