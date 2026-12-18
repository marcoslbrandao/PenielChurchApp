import ExpoModulesCore
import UIKit
import Vision
import CoreImage

// Recorte automatico (iPhone, iOS 17+): o mesmo recurso do "Copiar objeto"
// do iOS e das figurinhas do WhatsApp. Pod com minimo 15.1 (igual ao app) e
// a API protegida por #available, para o pod nao ser cortado do build.
public class RecorteModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Recorte")

    AsyncFunction("disponivel") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    AsyncFunction("recortar") { (uri: String, promise: Promise) in
      guard #available(iOS 17.0, *) else {
        promise.reject("indisponivel", "Recorte automatico precisa do iOS 17 ou mais novo.")
        return
      }
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let r = try RecorteModule.recortarFoto(uri)
          promise.resolve(r)
        } catch let e as NSError {
          promise.reject(e.domain, e.localizedDescription)
        }
      }
    }
  }

  @available(iOS 17.0, *)
  static func recortarFoto(_ uri: String) throws -> [String: Any] {
    guard let url = URL(string: uri), let dados = try? Data(contentsOf: url),
          let original = UIImage(data: dados) else {
      throw NSError(domain: "arquivo", code: 1, userInfo: [NSLocalizedDescriptionKey: "Nao foi possivel abrir a foto."])
    }
    // Foto grande demais pesa e demora: reduz para no maximo 1600 px,
    // ja com a orientacao certa (a foto do iPhone vem "deitada" por dentro).
    let base = reduzir(original, lado: 1600)
    guard let cg = base.cgImage else {
      throw NSError(domain: "arquivo", code: 2, userInfo: [NSLocalizedDescriptionKey: "Foto invalida."])
    }
    let pedido = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])
    try handler.perform([pedido])
    guard let resultado = pedido.results?.first, !resultado.allInstances.isEmpty else {
      throw NSError(domain: "nada", code: 3, userInfo: [NSLocalizedDescriptionKey: "Nenhuma pessoa ou objeto encontrado."])
    }
    let buffer = try resultado.generateMaskedImage(ofInstances: resultado.allInstances, from: handler, croppedToInstancesExtent: true)
    let ci = CIImage(cvPixelBuffer: buffer)
    let contexto = CIContext()
    guard let saida = contexto.createCGImage(ci, from: ci.extent) else {
      throw NSError(domain: "nada", code: 4, userInfo: [NSLocalizedDescriptionKey: "Falha ao gerar o recorte."])
    }
    let img = UIImage(cgImage: saida)
    guard let png = img.pngData() else {
      throw NSError(domain: "nada", code: 5, userInfo: [NSLocalizedDescriptionKey: "Falha ao gerar o recorte."])
    }
    let destino = FileManager.default.temporaryDirectory.appendingPathComponent("recorte-\(UUID().uuidString).png")
    try png.write(to: destino)
    return ["uri": destino.absoluteString, "largura": saida.width, "altura": saida.height]
  }

  static func reduzir(_ img: UIImage, lado: CGFloat) -> UIImage {
    let maior = max(img.size.width, img.size.height)
    let escala = maior > lado ? lado / maior : 1
    let tamanho = CGSize(width: floor(img.size.width * escala), height: floor(img.size.height * escala))
    let formato = UIGraphicsImageRendererFormat.default()
    formato.scale = 1
    return UIGraphicsImageRenderer(size: tamanho, format: formato).image { _ in
      img.draw(in: CGRect(origin: .zero, size: tamanho))
    }
  }
}
